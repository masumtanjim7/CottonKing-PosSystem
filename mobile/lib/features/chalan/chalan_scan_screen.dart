import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../../core/models/chalan_models.dart';
import '../../core/network/api_client.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/notification_bell_button.dart';
import '../orders/barcode_scanner_screen.dart';
import 'chalan_detail_screen.dart';

final _bdt = NumberFormat('#,##0.##', 'en_IN');

class ChalanScanScreen extends StatefulWidget {
  const ChalanScanScreen({super.key});

  @override
  State<ChalanScanScreen> createState() => _ChalanScanScreenState();
}

class _ChalanScanScreenState extends State<ChalanScanScreen> {
  final _manualCtrl = TextEditingController();

  List<ChalanSale> _pendingChalans = [];
  bool _loadingList = true;
  bool _lookingUp = false;
  String? _listError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadPendingChalans());
  }

  @override
  void dispose() {
    _manualCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadPendingChalans() async {
    setState(() {
      _loadingList = true;
      _listError = null;
    });
    try {
      final api = context.read<AuthProvider>().apiClient;
      final raw = await api.fetchAllPages(
        '/transactions/sales/',
        queryParameters: {'sale_type': 'WHOLESALE', 'status': 'COMPLETED'},
      );
      final parsed = raw.map(ChalanSale.fromJson).where((s) {
        return s.grnStatus == 'PENDING' || s.deliveryStatus != 'DELIVERED';
      }).toList();
      if (mounted) {
        setState(() => _pendingChalans = parsed);
      }
    } catch (e) {
      if (mounted) {
        setState(
          () => _listError = ApiClient.extractError(
            e,
            fallback: 'Could not load active deliveries & pending GRNs.',
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _loadingList = false);
    }
  }

  Future<void> _scanChalanBarcode() async {
    final code = await Navigator.of(context).push<String>(
      MaterialPageRoute<String>(
        builder: (_) => const BarcodeScannerScreen(
          title: 'Scan Chalan Barcode',
          hintText: 'Align CH-... Chalan barcode inside frame',
        ),
      ),
    );
    if (code == null || code.trim().isEmpty || !mounted) return;
    _manualCtrl.text = code.trim();
    await _lookupChalan(code.trim());
  }

  Future<void> _lookupChalan(String code) async {
    final trimmed = code.trim();
    if (trimmed.isEmpty) return;

    FocusScope.of(context).unfocus();
    setState(() => _lookingUp = true);

    try {
      final api = context.read<AuthProvider>().apiClient;
      final res = await api.dio.get<Map<String, dynamic>>(
        '/transactions/sales/lookup-chalan/',
        queryParameters: {'chalan': trimmed},
      );
      if (!mounted) return;
      if (res.data != null) {
        final sale = ChalanSale.fromJson(res.data!);
        await _openDetail(sale);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              ApiClient.extractError(
                e,
                fallback: 'No chalan found matching "$trimmed".',
              ),
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _lookingUp = false);
    }
  }

  Future<void> _openDetail(ChalanSale sale) async {
    final mutated = await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(
        builder: (_) => ChalanDetailScreen(initialSale: sale),
      ),
    );
    if (mutated == true && mounted) {
      await _loadPendingChalans();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Chalan & GRN'),
        actions: [
          IconButton(
            tooltip: 'Refresh List',
            onPressed: _loadingList ? null : _loadPendingChalans,
            icon: const Icon(
              Icons.refresh_rounded,
              color: AppColors.emeraldLight,
            ),
          ),
          const NotificationBellButton(),
        ],
      ),
      body: RefreshIndicator(
        color: AppColors.emerald,
        backgroundColor: AppColors.card,
        onRefresh: _loadPendingChalans,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            // Hero Chalan Scanner Card
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: AppColors.card,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: AppColors.emerald.withValues(alpha: 0.35),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    '360° CHALAN LOOKUP',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.8,
                      color: AppColors.emeraldLight,
                    ),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Scan a printed Chalan barcode for delivery updates, quick GRN entry, and 3-staff audit trail.',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: AppColors.textSecondary,
                      height: 1.35,
                    ),
                  ),
                  const SizedBox(height: 14),
                  SizedBox(
                    height: 52,
                    child: ElevatedButton.icon(
                      onPressed: _lookingUp ? null : _scanChalanBarcode,
                      icon: _lookingUp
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
                        _lookingUp ? 'Looking up...' : 'Scan Chalan Barcode',
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _manualCtrl,
                          style: AppTheme.mono(fontSize: 13),
                          textInputAction: TextInputAction.search,
                          onSubmitted: _lookupChalan,
                          decoration: const InputDecoration(
                            hintText: 'Enter CH-2026... or Invoice #',
                            isDense: true,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      OutlinedButton(
                        onPressed: _lookingUp
                            ? null
                            : () => _lookupChalan(_manualCtrl.text),
                        child: const Text('Find'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 18),

            // Pending GRN / Active Deliveries Header
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'PENDING GRN & ACTIVE DELIVERIES (${_pendingChalans.length})',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 0.8,
                    color: AppColors.textSecondary,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),

            if (_listError != null)
              Container(
                padding: const EdgeInsets.all(12),
                margin: const EdgeInsets.only(bottom: 12),
                decoration: BoxDecoration(
                  color: AppColors.danger.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: AppColors.danger.withValues(alpha: 0.4),
                  ),
                ),
                child: Text(
                  _listError!,
                  style: const TextStyle(
                    fontSize: 12,
                    color: Color(0xFFFCA5A5),
                  ),
                ),
              ),

            if (_loadingList)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 42),
                child: Center(
                  child: CircularProgressIndicator(color: AppColors.emerald),
                ),
              )
            else if (_pendingChalans.isEmpty)
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 36,
                ),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: AppColors.border),
                ),
                child: const Column(
                  children: [
                    Icon(
                      Icons.check_circle_outline_rounded,
                      size: 38,
                      color: AppColors.emerald,
                    ),
                    SizedBox(height: 10),
                    Text(
                      'All Deliveries & GRNs Cleared',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    SizedBox(height: 4),
                    Text(
                      'No wholesale chalans are awaiting delivery or GRN right now.',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 12.5,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ],
                ),
              )
            else
              ..._pendingChalans.map((sale) => _ChalanCard(
                    sale: sale,
                    onTap: () => _openDetail(sale),
                  )),
          ],
        ),
      ),
    );
  }
}

class _ChalanCard extends StatelessWidget {
  const _ChalanCard({required this.sale, required this.onTap});

  final ChalanSale sale;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final deliveryColor = switch (sale.deliveryStatus) {
      'DELIVERED' => AppColors.emerald,
      'DISPATCHED' => AppColors.info,
      _ => AppColors.amber,
    };
    final grnPending = sale.grnStatus == 'PENDING';
    final dateStr = DateFormat('dd MMM, hh:mm a').format(sale.soldAt.toLocal());

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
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
                  sale.displayRef,
                  style: AppTheme.mono(
                    fontSize: 13,
                    color: AppColors.emeraldLight,
                  ),
                ),
                const Spacer(),
                Text(
                  dateStr,
                  style: const TextStyle(
                    fontSize: 11,
                    color: AppColors.textMuted,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              sale.outletName != null && sale.outletName!.isNotEmpty
                  ? '${sale.customerName ?? "Client"} — ${sale.outletName}'
                  : (sale.customerName ?? 'Wholesale Client'),
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w700,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                _MiniTag(
                  label: 'Delivery: ${sale.deliveryStatus}',
                  color: deliveryColor,
                ),
                _MiniTag(
                  label: grnPending ? 'GRN Pending' : 'GRN: ${sale.grnStatus}',
                  color: grnPending ? AppColors.amber : AppColors.emerald,
                ),
                if (sale.poNumber.isNotEmpty)
                  _MiniTag(
                    label: 'PO: ${sale.poNumber}',
                    color: AppColors.textSecondary,
                  ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '৳${_bdt.format(sale.totalAmount)}  •  ${sale.totalUnits} pcs',
                  style: AppTheme.mono(
                    fontSize: 13.5,
                    color: AppColors.textPrimary,
                  ),
                ),
                const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      'Open 360°',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: AppColors.emeraldLight,
                      ),
                    ),
                    SizedBox(width: 4),
                    Icon(
                      Icons.chevron_right_rounded,
                      size: 16,
                      color: AppColors.emeraldLight,
                    ),
                  ],
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _MiniTag extends StatelessWidget {
  const _MiniTag({required this.label, required this.color});

  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 10.5,
          fontWeight: FontWeight.w700,
          color: color,
        ),
      ),
    );
  }
}
