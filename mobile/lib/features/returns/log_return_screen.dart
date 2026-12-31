import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../../core/models/chalan_models.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/notification_provider.dart';
import '../../core/theme/app_theme.dart';
import '../orders/barcode_scanner_screen.dart';

final _bdt = NumberFormat('#,##0.##', 'en_IN');

class LogReturnScreen extends StatefulWidget {
  const LogReturnScreen({super.key});

  @override
  State<LogReturnScreen> createState() => _LogReturnScreenState();
}

class _LogReturnScreenState extends State<LogReturnScreen>
    with SingleTickerProviderStateMixin {
  late final TabController _tabController;
  final _reasonCtrl = TextEditingController();

  List<ChalanSale> _recentSales = [];
  ChalanSale? _selectedSale;
  final Map<String, int> _returnQuantities = {};
  String _returnType = 'REFUND';

  List<SaleReturnModel> _recentReturns = [];
  bool _loadingSales = true;
  bool _loadingReturns = true;
  bool _submitting = false;
  String? _quarantineBanner;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadSales();
      _loadRecentReturns();
    });
  }

  @override
  void dispose() {
    _tabController.dispose();
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadSales() async {
    setState(() => _loadingSales = true);
    try {
      final api = context.read<AuthProvider>().apiClient;
      final raw = await api.fetchAllPages(
        '/transactions/sales/',
        queryParameters: {'status': 'COMPLETED'},
      );
      if (mounted) {
        setState(() {
          _recentSales = raw.map(ChalanSale.fromJson).toList();
        });
      }
    } catch (_) {
      // handled gracefully
    } finally {
      if (mounted) setState(() => _loadingSales = false);
    }
  }

  Future<void> _loadRecentReturns() async {
    setState(() => _loadingReturns = true);
    try {
      final api = context.read<AuthProvider>().apiClient;
      final raw = await api.fetchAllPages('/transactions/returns/');
      if (mounted) {
        setState(() {
          _recentReturns = raw.map(SaleReturnModel.fromJson).toList();
        });
      }
    } catch (_) {
      // ignore
    } finally {
      if (mounted) setState(() => _loadingReturns = false);
    }
  }

  void _selectSale(ChalanSale sale) {
    setState(() {
      _selectedSale = sale;
      _returnQuantities.clear();
      for (final item in sale.items) {
        _returnQuantities[item.variantId] = 0;
      }
    });
  }

  Future<void> _scanChalanForReturn() async {
    final code = await Navigator.of(context).push<String>(
      MaterialPageRoute<String>(
        builder: (_) => const BarcodeScannerScreen(
          title: 'Scan Chalan for Return',
          hintText: 'Scan CH-... Chalan barcode to load its items',
        ),
      ),
    );
    if (code == null || code.trim().isEmpty || !mounted) return;

    try {
      final api = context.read<AuthProvider>().apiClient;
      final res = await api.dio.get<Map<String, dynamic>>(
        '/transactions/sales/lookup-chalan/',
        queryParameters: {'chalan': code.trim()},
      );
      if (!mounted || res.data == null) return;
      final sale = ChalanSale.fromJson(res.data!);
      _selectSale(sale);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Loaded Chalan ${sale.displayRef}.')),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              ApiClient.extractError(
                e,
                fallback: 'No chalan found for "$code".',
              ),
            ),
          ),
        );
      }
    }
  }

  Future<void> _scanProductInsideChalan() async {
    if (_selectedSale == null) return;
    final code = await Navigator.of(context).push<String>(
      MaterialPageRoute<String>(
        builder: (_) => const BarcodeScannerScreen(
          title: 'Scan Returned Product',
          hintText: 'Scan product barcode to increment return quantity',
        ),
      ),
    );
    if (code == null || code.trim().isEmpty || !mounted) return;

    try {
      final api = context.read<AuthProvider>().apiClient;
      final res = await api.dio.get<Map<String, dynamic>>(
        '/catalog/variants/lookup/',
        queryParameters: {'barcode': code.trim()},
      );
      if (!mounted || res.data == null) return;
      final vid = res.data!['id']?.toString() ?? '';
      final match =
          _selectedSale!.items.where((i) => i.variantId == vid).firstOrNull;
      if (match == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('That product is not in the selected Chalan.'),
          ),
        );
        return;
      }
      final current = _returnQuantities[vid] ?? 0;
      if (current < match.quantity) {
        setState(() => _returnQuantities[vid] = current + 1);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(ApiClient.extractError(e))),
        );
      }
    }
  }

  Future<void> _submitReturn() async {
    if (_selectedSale == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select or scan a Chalan first.')),
      );
      return;
    }

    final payloadItems = <Map<String, dynamic>>[];
    for (final item in _selectedSale!.items) {
      final qty = _returnQuantities[item.variantId] ?? 0;
      if (qty > 0) {
        payloadItems.add({
          'variant': item.variantId,
          'quantity': qty,
        });
      }
    }

    if (payloadItems.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Set return quantity for at least one product.'),
        ),
      );
      return;
    }

    setState(() {
      _submitting = true;
      _quarantineBanner = null;
    });

    try {
      final api = context.read<AuthProvider>().apiClient;
      final res = await api.dio.post<Map<String, dynamic>>(
        '/transactions/returns/',
        data: {
          'original_sale': _selectedSale!.id,
          'return_type': _returnType,
          'reason': _reasonCtrl.text.trim(),
          'items': payloadItems,
        },
      );

      if (!mounted) return;
      final retNo = res.data?['return_number']?.toString() ?? 'Return';
      setState(() {
        _quarantineBanner =
            '$retNo logged in Quarantine — Warehouse must inspect and confirm before stock updates.';
        _selectedSale = null;
        _returnQuantities.clear();
        _reasonCtrl.clear();
      });
      context.read<NotificationProvider>().pollUnreadCount();
      await _loadRecentReturns();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              ApiClient.extractError(e, fallback: 'Could not log return.'),
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Return Products'),
        bottom: TabBar(
          controller: _tabController,
          indicatorColor: AppColors.emerald,
          labelColor: AppColors.emeraldLight,
          unselectedLabelColor: AppColors.textSecondary,
          tabs: [
            const Tab(text: 'Log Return'),
            Tab(text: 'Recent Returns (${_recentReturns.length})'),
          ],
        ),
      ),
      body: TabBarView(
        controller: _tabController,
        children: [
          // TAB 1: LOG RETURN (QUARANTINE HOLD)
          ListView(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 36),
            children: [
              // Quarantine Info Banner
              Container(
                padding: const EdgeInsets.all(14),
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(
                  color: AppColors.amber.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: AppColors.amber.withValues(alpha: 0.45),
                  ),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(
                      Icons.shield_outlined,
                      color: AppColors.amber,
                      size: 20,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        _quarantineBanner ??
                            'Returned products are held in Warehouse Quarantine and will NOT update sellable stock until inspected and confirmed.',
                        style: const TextStyle(
                          fontSize: 12.5,
                          height: 1.4,
                          color: Color(0xFFFDE68A),
                        ),
                      ),
                    ),
                  ],
                ),
              ),

              // Step 1: Scan or Pick Chalan
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      '1. SELECT OR SCAN CHALAN',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.8,
                        color: AppColors.emeraldLight,
                      ),
                    ),
                    const SizedBox(height: 12),
                    ElevatedButton.icon(
                      onPressed: _scanChalanForReturn,
                      icon: const Icon(Icons.qr_code_scanner_rounded, size: 20),
                      label: const Text('Scan Chalan Barcode'),
                    ),
                    const SizedBox(height: 12),
                    if (_loadingSales)
                      const Padding(
                        padding: EdgeInsets.all(8),
                        child: Center(
                          child: SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: AppColors.emerald,
                            ),
                          ),
                        ),
                      )
                    else
                      DropdownButtonFormField<String>(
                        key: ValueKey('ret-sale-${_selectedSale?.id ?? "none"}'),
                        initialValue: _recentSales.any(
                          (s) => s.id == _selectedSale?.id,
                        )
                            ? _selectedSale?.id
                            : null,
                        isExpanded: true,
                        dropdownColor: AppColors.cardElevated,
                        decoration: const InputDecoration(
                          labelText: 'Or pick recent Chalan / Invoice',
                        ),
                        items: _recentSales.take(40).map((s) {
                          final client = s.outletName != null &&
                                  s.outletName!.isNotEmpty
                              ? '${s.customerName ?? "Client"} (${s.outletName})'
                              : (s.customerName ?? 'Walk-in');
                          return DropdownMenuItem<String>(
                            value: s.id,
                            child: Text(
                              '${s.displayRef} — $client',
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 13),
                            ),
                          );
                        }).toList(),
                        onChanged: (val) {
                          final found =
                              _recentSales.where((s) => s.id == val).firstOrNull;
                          if (found != null) _selectSale(found);
                        },
                      ),
                  ],
                ),
              ),

              if (_selectedSale != null) ...[
                const SizedBox(height: 14),
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: AppColors.card,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '2. RETURN ITEMS (${_selectedSale!.displayRef})',
                              style: const TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                letterSpacing: 0.8,
                                color: AppColors.emeraldLight,
                              ),
                            ),
                          ),
                          TextButton.icon(
                            onPressed: _scanProductInsideChalan,
                            icon: const Icon(
                              Icons.qr_code_scanner_rounded,
                              size: 16,
                            ),
                            label: const Text(
                              'Scan Item',
                              style: TextStyle(fontSize: 12),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      ..._selectedSale!.items.map((item) {
                        final qty = _returnQuantities[item.variantId] ?? 0;
                        return Container(
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          decoration: const BoxDecoration(
                            border: Border(
                              bottom: BorderSide(color: AppColors.border),
                            ),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      item.productName,
                                      style: const TextStyle(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w700,
                                        color: AppColors.textPrimary,
                                      ),
                                    ),
                                    Text(
                                      '${item.sku} • Sold: ${item.quantity} pcs',
                                      style: AppTheme.mono(
                                        fontSize: 11,
                                        color: AppColors.textSecondary,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              Row(
                                children: [
                                  IconButton(
                                    onPressed: qty > 0
                                        ? () => setState(
                                              () => _returnQuantities[
                                                  item.variantId] = qty - 1,
                                            )
                                        : null,
                                    icon: const Icon(
                                      Icons.remove_circle_outline_rounded,
                                      color: AppColors.textSecondary,
                                    ),
                                  ),
                                  SizedBox(
                                    width: 28,
                                    child: Text(
                                      '$qty',
                                      textAlign: TextAlign.center,
                                      style: AppTheme.mono(
                                        fontSize: 14,
                                        color: qty > 0
                                            ? AppColors.amber
                                            : AppColors.textMuted,
                                      ),
                                    ),
                                  ),
                                  IconButton(
                                    onPressed: qty < item.quantity
                                        ? () => setState(
                                              () => _returnQuantities[
                                                  item.variantId] = qty + 1,
                                            )
                                        : null,
                                    icon: const Icon(
                                      Icons.add_circle_outline_rounded,
                                      color: AppColors.emerald,
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        );
                      }),
                      const SizedBox(height: 14),
                      SegmentedButton<String>(
                        segments: const [
                          ButtonSegment(value: 'REFUND', label: Text('Refund')),
                          ButtonSegment(
                            value: 'EXCHANGE',
                            label: Text('Exchange'),
                          ),
                        ],
                        selected: {_returnType},
                        onSelectionChanged: (sel) =>
                            setState(() => _returnType = sel.first),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _reasonCtrl,
                        maxLines: 2,
                        decoration: const InputDecoration(
                          labelText: 'Return Reason',
                          hintText: 'Damaged carton, wrong size, showroom return...',
                        ),
                      ),
                      const SizedBox(height: 16),
                      SizedBox(
                        height: 50,
                        child: ElevatedButton.icon(
                          onPressed: _submitting ? null : _submitReturn,
                          icon: _submitting
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Color(0xFF042217),
                                  ),
                                )
                              : const Icon(
                                  Icons.assignment_return_rounded,
                                  size: 18,
                                ),
                          label: Text(
                            _submitting
                                ? 'Submitting...'
                                : 'Log Return to Quarantine',
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),

          // TAB 2: RECENT RETURNS LIST
          RefreshIndicator(
            color: AppColors.emerald,
            backgroundColor: AppColors.card,
            onRefresh: _loadRecentReturns,
            child: _loadingReturns
                ? const Center(
                    child: CircularProgressIndicator(color: AppColors.emerald),
                  )
                : _recentReturns.isEmpty
                    ? ListView(
                        padding: const EdgeInsets.all(24),
                        children: [
                          Container(
                            padding: const EdgeInsets.all(32),
                            decoration: BoxDecoration(
                              color: AppColors.card,
                              borderRadius: BorderRadius.circular(18),
                              border: Border.all(color: AppColors.border),
                            ),
                            child: const Column(
                              children: [
                                Icon(
                                  Icons.assignment_return_outlined,
                                  size: 38,
                                  color: AppColors.textMuted,
                                ),
                                SizedBox(height: 8),
                                Text(
                                  'No returns logged yet',
                                  style: TextStyle(
                                    fontSize: 14.5,
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.textPrimary,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      )
                    : ListView.builder(
                        padding: const EdgeInsets.fromLTRB(16, 14, 16, 32),
                        itemCount: _recentReturns.length,
                        itemBuilder: (_, idx) {
                          final ret = _recentReturns[idx];
                          final (statusLabel, statusColor) =
                              switch (ret.inspectionStatus) {
                            'CONFIRMED_RESTOCKED' => (
                                'Confirmed & Restocked',
                                AppColors.emerald
                              ),
                            'REJECTED_DAMAGED' => (
                                'Damaged / Rejected',
                                AppColors.danger
                              ),
                            _ => ('Pending Check', AppColors.amber),
                          };
                          final dateStr = DateFormat('dd MMM, hh:mm a')
                              .format(ret.createdAt.toLocal());

                          return Container(
                            margin: const EdgeInsets.only(bottom: 10),
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: AppColors.card,
                              borderRadius: BorderRadius.circular(16),
                              border: Border.all(color: AppColors.border),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Text(
                                      ret.returnNumber,
                                      style: AppTheme.mono(
                                        fontSize: 13,
                                        color: AppColors.emeraldLight,
                                      ),
                                    ),
                                    const Spacer(),
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 3,
                                      ),
                                      decoration: BoxDecoration(
                                        color:
                                            statusColor.withValues(alpha: 0.14),
                                        borderRadius: BorderRadius.circular(10),
                                        border: Border.all(
                                          color: statusColor.withValues(
                                            alpha: 0.45,
                                          ),
                                        ),
                                      ),
                                      child: Text(
                                        statusLabel,
                                        style: TextStyle(
                                          fontSize: 10.5,
                                          fontWeight: FontWeight.w700,
                                          color: statusColor,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  '${ret.customerName ?? "Walk-in"}${ret.outletName != null ? " — ${ret.outletName}" : ""}',
                                  style: const TextStyle(
                                    fontSize: 14,
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.textPrimary,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  'Ref: ${ret.originalChalanNumber ?? ret.originalInvoiceNumber}  •  ${ret.totalUnits} pcs  •  ৳${_bdt.format(ret.totalRefundAmount)}',
                                  style: AppTheme.mono(
                                    fontSize: 11.5,
                                    color: AppColors.textSecondary,
                                  ),
                                ),
                                if (ret.reason.isNotEmpty) ...[
                                  const SizedBox(height: 6),
                                  Text(
                                    'Reason: ${ret.reason}',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      color: AppColors.textSecondary,
                                    ),
                                  ),
                                ],
                                const SizedBox(height: 4),
                                Text(
                                  dateStr,
                                  style: const TextStyle(
                                    fontSize: 11,
                                    color: AppColors.textMuted,
                                  ),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}
