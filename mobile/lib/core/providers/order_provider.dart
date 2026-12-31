import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/order_models.dart';
import '../network/api_client.dart';

class SubmitOrderOutcome {
  const SubmitOrderOutcome({
    this.postedOrder,
    this.offlineDraft,
    this.errorMessage,
  });

  final FieldOrder? postedOrder;
  final OfflineFieldOrderDraft? offlineDraft;
  final String? errorMessage;

  bool get isOnlineSuccess => postedOrder != null;
  bool get isSavedOffline => offlineDraft != null;
}

class SyncQueueResult {
  const SyncQueueResult({
    required this.syncedCount,
    required this.failedCount,
    this.lastError,
  });

  final int syncedCount;
  final int failedCount;
  final String? lastError;
}

class OrderProvider extends ChangeNotifier {
  OrderProvider({required this.apiClient});

  static const String _prefCustomers = 'ck_cache_customers_v1';
  static const String _prefVariants = 'ck_cache_variants_v1';
  static const String _prefOfflineQueue = 'ck_offline_orders_queue_v1';

  final ApiClient apiClient;

  List<Customer> _customers = [];
  List<ProductVariantLookup> _cachedVariants = [];
  List<OfflineFieldOrderDraft> _offlineDrafts = [];
  List<FieldOrder> _serverOrders = [];

  bool _loadingCustomers = false;
  bool _loadingOrders = false;
  bool _syncingQueue = false;
  bool _usingOfflineCatalog = false;
  String? _ordersError;

  List<Customer> get customers => _customers;
  List<ProductVariantLookup> get cachedVariants => _cachedVariants;
  List<OfflineFieldOrderDraft> get offlineDrafts => _offlineDrafts;
  List<FieldOrder> get serverOrders => _serverOrders;

  int get pendingOfflineCount => _offlineDrafts.length;
  bool get loadingCustomers => _loadingCustomers;
  bool get loadingOrders => _loadingOrders;
  bool get syncingQueue => _syncingQueue;
  bool get usingOfflineCatalog => _usingOfflineCatalog;
  String? get ordersError => _ordersError;

  Future<void> bootstrap() async {
    await _loadLocalCaches();
    await Future.wait([
      refreshCustomers(),
      refreshVariantCache(),
      refreshServerOrders(),
    ]);
  }

  Future<void> _loadLocalCaches() async {
    final prefs = await SharedPreferences.getInstance();

    final custStr = prefs.getString(_prefCustomers);
    if (custStr != null && custStr.isNotEmpty) {
      try {
        final decoded = jsonDecode(custStr);
        if (decoded is List) {
          _customers = decoded
              .whereType<Map>()
              .map((e) => Customer.fromJson(Map<String, dynamic>.from(e)))
              .toList();
        }
      } catch (_) {}
    }

    final varStr = prefs.getString(_prefVariants);
    if (varStr != null && varStr.isNotEmpty) {
      try {
        final decoded = jsonDecode(varStr);
        if (decoded is List) {
          _cachedVariants = decoded
              .whereType<Map>()
              .map(
                (e) =>
                    ProductVariantLookup.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList();
        }
      } catch (_) {}
    }

    final queueStr = prefs.getString(_prefOfflineQueue);
    if (queueStr != null && queueStr.isNotEmpty) {
      try {
        final decoded = jsonDecode(queueStr);
        if (decoded is List) {
          _offlineDrafts = decoded
              .whereType<Map>()
              .map(
                (e) => OfflineFieldOrderDraft.fromJson(
                  Map<String, dynamic>.from(e),
                ),
              )
              .toList();
        }
      } catch (_) {}
    }

    notifyListeners();
  }

  Future<void> _persistOfflineQueue() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
      _prefOfflineQueue,
      jsonEncode(_offlineDrafts.map((d) => d.toJson()).toList()),
    );
  }

  Future<void> refreshCustomers() async {
    _loadingCustomers = true;
    notifyListeners();
    try {
      final raw = await apiClient.fetchAllPages(
        '/parties/customers/',
        queryParameters: {'is_active': true},
      );
      _customers = raw.map(Customer.fromJson).toList();
      _usingOfflineCatalog = false;

      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(
        _prefCustomers,
        jsonEncode(_customers.map((c) => c.toJson()).toList()),
      );
    } catch (_) {
      _usingOfflineCatalog = true;
    } finally {
      _loadingCustomers = false;
      notifyListeners();
    }
  }

  Future<void> refreshVariantCache() async {
    try {
      final results = await Future.wait([
        apiClient.fetchAllPages(
          '/catalog/variants/',
          queryParameters: {'is_active': true},
        ),
        apiClient.fetchAllPages('/inventory/branch-stock/'),
      ]);

      final variantsRaw = results[0];
      final stockRaw = results[1];

      final stockByVariant = <String, int>{};
      for (final row in stockRaw) {
        final vid = row['variant']?.toString() ?? '';
        final qty = (row['quantity'] as num?)?.toInt() ?? 0;
        if (vid.isNotEmpty) {
          stockByVariant[vid] = (stockByVariant[vid] ?? 0) + qty;
        }
      }

      _cachedVariants = variantsRaw.map((v) {
        final parsed = ProductVariantLookup.fromJson(v);
        return parsed.copyWith(
          warehouseStock: stockByVariant[parsed.id] ?? parsed.warehouseStock,
        );
      }).toList();

      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(
        _prefVariants,
        jsonEncode(_cachedVariants.map((v) => v.toJson()).toList()),
      );
      notifyListeners();
    } catch (_) {
      // Keep existing local cache silently when offline
    }
  }

  /// Resolves any Mother or Client barcode (33..., 55..., 77...) online first,
  /// transparently falling back to local cached catalog when offline.
  Future<ProductVariantLookup?> lookupBarcode(String rawCode) async {
    final code = rawCode.trim();
    if (code.isEmpty) return null;

    try {
      final response = await apiClient.dio.get<Map<String, dynamic>>(
        '/catalog/variants/lookup/',
        queryParameters: {'barcode': code},
      );
      final data = response.data;
      if (data != null) {
        return ProductVariantLookup.fromJson(data);
      }
    } catch (e) {
      if (!ApiClient.isNetworkError(e)) {
        // 404 or validation error -> also check local cache by SKU/base code
        return _lookupInLocalCache(code);
      }
    }

    return _lookupInLocalCache(code);
  }

  ProductVariantLookup? _lookupInLocalCache(String code) {
    final normalized = code.trim().toLowerCase();
    for (final v in _cachedVariants) {
      for (final cb in v.clientBarcodes) {
        if (cb.barcode.toLowerCase() == normalized) {
          return v.copyWith(
            matchedBarcode: cb.barcode,
            matchedVia: 'CLIENT_BARCODE',
            matchedCustomerName: cb.customerName,
            matchedClientItemName: cb.clientItemName,
          );
        }
      }
      if (v.barcode.toLowerCase() == normalized ||
          v.baseBarcode.toLowerCase() == normalized ||
          v.sku.toLowerCase() == normalized) {
        return v.copyWith(
          matchedBarcode: code.trim(),
          matchedVia: 'MOTHER_BARCODE',
        );
      }
    }
    return null;
  }

  List<ProductVariantLookup> searchCachedVariants(String query) {
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return _cachedVariants.take(30).toList();
    return _cachedVariants.where((v) {
      if (v.productName.toLowerCase().contains(q) ||
          v.sku.toLowerCase().contains(q) ||
          v.barcode.toLowerCase().contains(q) ||
          v.baseBarcode.toLowerCase().contains(q) ||
          v.size.toLowerCase().contains(q) ||
          v.color.toLowerCase().contains(q)) {
        return true;
      }
      return v.clientBarcodes.any(
        (b) =>
            b.barcode.toLowerCase().contains(q) ||
            b.clientItemName.toLowerCase().contains(q),
      );
    }).take(40).toList();
  }

  Future<SubmitOrderOutcome> submitFieldOrder({
    required Customer customer,
    CustomerOutlet? outlet,
    String? orderTakerId,
    String? orderTakerName,
    required String poNumber,
    required String notes,
    required List<FieldOrderItemDraft> items,
  }) async {
    final draft = OfflineFieldOrderDraft(
      localId: 'OFF-${DateTime.now().millisecondsSinceEpoch}',
      customerId: customer.id,
      customerName: customer.name,
      outletId: outlet?.id,
      outletName: outlet?.name,
      outletAddress: outlet?.address,
      orderTakerId: orderTakerId,
      orderTakerName: orderTakerName,
      poNumber: poNumber.trim(),
      notes: notes.trim(),
      items: List<FieldOrderItemDraft>.from(items),
      createdAtIso: DateTime.now().toIso8601String(),
    );

    try {
      final response = await apiClient.dio.post<Map<String, dynamic>>(
        '/transactions/field-orders/',
        data: draft.toApiPayload(),
      );
      final posted = FieldOrder.fromJson(response.data ?? <String, dynamic>{});
      _serverOrders = [posted, ..._serverOrders];
      notifyListeners();
      return SubmitOrderOutcome(postedOrder: posted);
    } catch (e) {
      if (ApiClient.isNetworkError(e)) {
        _offlineDrafts = [draft, ..._offlineDrafts];
        await _persistOfflineQueue();
        notifyListeners();
        return SubmitOrderOutcome(offlineDraft: draft);
      }
      return SubmitOrderOutcome(
        errorMessage: ApiClient.extractError(
          e,
          fallback: 'Failed to submit order.',
        ),
      );
    }
  }

  Future<SyncQueueResult> syncOfflineOrders() async {
    if (_syncingQueue || _offlineDrafts.isEmpty) {
      return const SyncQueueResult(syncedCount: 0, failedCount: 0);
    }

    _syncingQueue = true;
    notifyListeners();

    var synced = 0;
    var failed = 0;
    String? lastError;
    final remaining = <OfflineFieldOrderDraft>[];

    for (final draft in _offlineDrafts) {
      try {
        await apiClient.dio.post<Map<String, dynamic>>(
          '/transactions/field-orders/',
          data: draft.toApiPayload(),
        );
        synced += 1;
      } catch (e) {
        failed += 1;
        lastError = ApiClient.extractError(e, fallback: 'Sync failed.');
        remaining.add(draft);
      }
    }

    _offlineDrafts = remaining;
    await _persistOfflineQueue();
    _syncingQueue = false;
    notifyListeners();

    if (synced > 0) {
      await refreshServerOrders();
    }

    return SyncQueueResult(
      syncedCount: synced,
      failedCount: failed,
      lastError: lastError,
    );
  }

  Future<void> deleteOfflineDraft(String localId) async {
    _offlineDrafts = _offlineDrafts.where((d) => d.localId != localId).toList();
    await _persistOfflineQueue();
    notifyListeners();
  }

  Future<void> refreshServerOrders({String? statusFilter}) async {
    _loadingOrders = true;
    _ordersError = null;
    notifyListeners();

    try {
      final params = <String, dynamic>{};
      if (statusFilter != null &&
          statusFilter.isNotEmpty &&
          statusFilter != 'ALL') {
        params['status'] = statusFilter;
      }
      final raw = await apiClient.fetchAllPages(
        '/transactions/field-orders/',
        queryParameters: params,
      );
      _serverOrders = raw.map(FieldOrder.fromJson).toList();
    } catch (e) {
      _ordersError = ApiClient.extractError(
        e,
        fallback: 'Could not refresh orders.',
      );
    } finally {
      _loadingOrders = false;
      notifyListeners();
    }
  }
}
