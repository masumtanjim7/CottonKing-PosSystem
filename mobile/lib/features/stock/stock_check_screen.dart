import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../../core/models/order_models.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/order_provider.dart';
import '../../core/theme/app_theme.dart';
import '../orders/barcode_scanner_screen.dart';

final _bdt = NumberFormat('#,##0.##', 'en_IN');

class StockCheckScreen extends StatefulWidget {
  const StockCheckScreen({super.key});

  @override
  State<StockCheckScreen> createState() => _StockCheckScreenState();
}

class _StockCheckScreenState extends State<StockCheckScreen> {
  final _searchCtrl = TextEditingController();

  List<ProductVariantLookup> _results = [];
  Map<String, int> _stockMap = {};
  ProductVariantLookup? _scannedHighlight;
  bool _loading = true;
  bool _scanning = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadInitial());
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadInitial() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final api = context.read<AuthProvider>().apiClient;
      final res = await Future.wait([
        api.fetchAllPages('/inventory/branch-stock/'),
        api.fetchAllPages(
          '/catalog/variants/',
          queryParameters: {'is_active': true},
        ),
      ]);

      final stockByVariant = <String, int>{};
      for (final row in res[0]) {
        final vid = row['variant']?.toString() ?? '';
        final qty = (row['quantity'] as num?)?.toInt() ?? 0;
        if (vid.isNotEmpty) {
          stockByVariant[vid] = (stockByVariant[vid] ?? 0) + qty;
        }
      }

      final variants = res[1].map((v) {
        final parsed = ProductVariantLookup.fromJson(v);
        return parsed.copyWith(
          warehouseStock: stockByVariant[parsed.id] ?? parsed.warehouseStock,
        );
      }).toList();

      if (mounted) {
        setState(() {
          _stockMap = stockByVariant;
          _results = variants;
        });
      }
    } catch (e) {
      if (mounted) {
        // Fallback to cached variants from OrderProvider if offline
        final cached = context.read<OrderProvider>().cachedVariants;
        setState(() {
          _results = cached;
          _error = cached.isEmpty
              ? ApiClient.extractError(e, fallback: 'Could not load catalog.')
              : 'Offline mode: showing locally cached warehouse stock.';
        });
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _searchServer(String query) async {
    final trimmed = query.trim();
    if (trimmed.isEmpty) {
      setState(() => _scannedHighlight = null);
      await _loadInitial();
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
      _scannedHighlight = null;
    });

    try {
      final api = context.read<AuthProvider>().apiClient;
      final raw = await api.fetchAllPages(
        '/catalog/variants/',
        queryParameters: {'search': trimmed, 'is_active': true},
      );
      final variants = raw.map((v) {
        final parsed = ProductVariantLookup.fromJson(v);
        return parsed.copyWith(
          warehouseStock: _stockMap[parsed.id] ?? parsed.warehouseStock,
        );
      }).toList();
      if (mounted) {
        setState(() => _results = variants);
      }
    } catch (e) {
      if (mounted) {
        final local = context.read<OrderProvider>().searchCachedVariants(trimmed);
        setState(() {
          _results = local;
          _error = local.isEmpty
              ? ApiClient.extractError(e, fallback: 'Search failed.')
              : null;
        });
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _scanBarcode() async {
    final code = await Navigator.of(context).push<String>(
      MaterialPageRoute<String>(
        builder: (_) => const BarcodeScannerScreen(
          title: 'Scan Stock & Price Check',
          hintText: 'Scan any client (33/55/77) or CottonKing barcode',
        ),
      ),
    );
    if (code == null || code.trim().isEmpty || !mounted) return;

    setState(() {
      _scanning = true;
      _error = null;
    });
    try {
      final api = context.read<AuthProvider>().apiClient;
      final res = await api.dio.get<Map<String, dynamic>>(
        '/catalog/variants/lookup/',
        queryParameters: {'barcode': code.trim()},
      );
      if (!mounted) return;
      if (res.data != null) {
        final found = ProductVariantLookup.fromJson(res.data!);
        setState(() {
          _scannedHighlight = found;
          _searchCtrl.text = code.trim();
        });
      }
    } catch (e) {
      if (!mounted) return;
      final local =
          await context.read<OrderProvider>().lookupBarcode(code.trim());
      if (!mounted) return;
      if (local != null) {
        setState(() {
          _scannedHighlight = local;
          _searchCtrl.text = code.trim();
        });
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              ApiClient.extractError(
                e,
                fallback: 'No product found for barcode "$code".',
              ),
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _scanning = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Stock & Price Check'),
        actions: [
          IconButton(
            tooltip: 'Refresh Stock',
            onPressed: _loading ? null : _loadInitial,
            icon: const Icon(
              Icons.refresh_rounded,
              color: AppColors.emeraldLight,
            ),
          ),
        ],
      ),
      body: RefreshIndicator(
        color: AppColors.emerald,
        backgroundColor: AppColors.card,
        onRefresh: _loadInitial,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            // Scan & Search Controls
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: AppColors.card,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: AppColors.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SizedBox(
                    height: 50,
                    child: ElevatedButton.icon(
                      onPressed: _scanning ? null : _scanBarcode,
                      icon: _scanning
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Color(0xFF042217),
                              ),
                            )
                          : const Icon(Icons.qr_code_scanner_rounded, size: 22),
                      label: Text(
                        _scanning
                            ? 'Looking up Barcode...'
                            : 'Scan Barcode for Live Stock & TP/MRP',
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _searchCtrl,
                          textInputAction: TextInputAction.search,
                          onSubmitted: _searchServer,
                          decoration: InputDecoration(
                            hintText: 'Search product, SKU, or barcode...',
                            isDense: true,
                            prefixIcon: const Icon(
                              Icons.search_rounded,
                              size: 19,
                              color: AppColors.textSecondary,
                            ),
                            suffixIcon: _searchCtrl.text.isNotEmpty
                                ? IconButton(
                                    icon: const Icon(Icons.close_rounded, size: 17),
                                    onPressed: () {
                                      _searchCtrl.clear();
                                      _searchServer('');
                                    },
                                  )
                                : null,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      OutlinedButton(
                        onPressed: () => _searchServer(_searchCtrl.text),
                        child: const Text('Search'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            if (_error != null) ...[
              Container(
                padding: const EdgeInsets.all(12),
                margin: const EdgeInsets.only(bottom: 12),
                decoration: BoxDecoration(
                  color: AppColors.amber.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: AppColors.amber.withValues(alpha: 0.4),
                  ),
                ),
                child: Text(
                  _error!,
                  style: const TextStyle(
                    fontSize: 12,
                    color: Color(0xFFFDE68A),
                  ),
                ),
              ),
            ],

            // Highlighted Scanned Product Card
            if (_scannedHighlight != null) ...[
              const Text(
                'SCANNED MATCH',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.8,
                  color: AppColors.emeraldLight,
                ),
              ),
              const SizedBox(height: 8),
              _VariantStockCard(
                variant: _scannedHighlight!,
                highlighted: true,
              ),
              const SizedBox(height: 16),
            ],

            Text(
              'WAREHOUSE VARIANTS (${_results.length})',
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                letterSpacing: 0.8,
                color: AppColors.textSecondary,
              ),
            ),
            const SizedBox(height: 10),

            if (_loading)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 42),
                child: Center(
                  child: CircularProgressIndicator(color: AppColors.emerald),
                ),
              )
            else if (_results.isEmpty)
              Container(
                padding: const EdgeInsets.all(32),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: AppColors.border),
                ),
                child: const Column(
                  children: [
                    Icon(
                      Icons.inventory_2_outlined,
                      size: 36,
                      color: AppColors.textMuted,
                    ),
                    SizedBox(height: 8),
                    Text(
                      'No matching variants found',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textPrimary,
                      ),
                    ),
                  ],
                ),
              )
            else
              ..._results.map((v) => _VariantStockCard(variant: v)),
          ],
        ),
      ),
    );
  }
}

class _VariantStockCard extends StatelessWidget {
  const _VariantStockCard({
    required this.variant,
    this.highlighted = false,
  });

  final ProductVariantLookup variant;
  final bool highlighted;

  @override
  Widget build(BuildContext context) {
    final stockColor = variant.warehouseStock <= 0
        ? AppColors.danger
        : variant.warehouseStock <= 10
            ? AppColors.amber
            : AppColors.emerald;
    final stockLabel = variant.warehouseStock <= 0
        ? 'Out of Stock (0)'
        : variant.warehouseStock <= 10
            ? 'Low Stock (${variant.warehouseStock})'
            : 'In Stock (${variant.warehouseStock})';

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.card,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: highlighted
              ? AppColors.emerald
              : AppColors.border,
          width: highlighted ? 1.5 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      variant.productName,
                      style: const TextStyle(
                        fontSize: 14.5,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    if (variant.variantLabel.isNotEmpty)
                      Text(
                        variant.variantLabel,
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    const SizedBox(height: 3),
                    Text(
                      '${variant.sku}${variant.baseBarcode.isNotEmpty ? "  •  Base: ${variant.baseBarcode}" : ""}',
                      style: AppTheme.mono(
                        fontSize: 11,
                        color: AppColors.emeraldLight,
                      ),
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 9,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: stockColor.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: stockColor.withValues(alpha: 0.45)),
                ),
                child: Text(
                  stockLabel,
                  style: AppTheme.mono(fontSize: 10.5, color: stockColor),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: AppColors.background,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: AppColors.border),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'TP: ৳${_bdt.format(variant.tradePrice)}',
                  style: AppTheme.mono(
                    fontSize: 13,
                    color: AppColors.emeraldLight,
                  ),
                ),
                Text(
                  'MRP: ৳${_bdt.format(variant.mrp)}',
                  style: AppTheme.mono(
                    fontSize: 13,
                    color: AppColors.textPrimary,
                  ),
                ),
              ],
            ),
          ),
          if (variant.clientBarcodes.isNotEmpty) ...[
            const SizedBox(height: 10),
            const Text(
              'Mapped Client Barcodes:',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: AppColors.textSecondary,
              ),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: variant.clientBarcodes.map((cb) {
                final label = cb.customerName != null &&
                        cb.customerName!.isNotEmpty
                    ? '${cb.customerName}: ${cb.barcode}'
                    : cb.barcode;
                return Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.emerald.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(
                      color: AppColors.emerald.withValues(alpha: 0.35),
                    ),
                  ),
                  child: Text(
                    label,
                    style: AppTheme.mono(
                      fontSize: 10.5,
                      color: AppColors.emeraldLight,
                    ),
                  ),
                );
              }).toList(),
            ),
          ],
        ],
      ),
    );
  }
}
