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

class ChalanDetailScreen extends StatefulWidget {
  const ChalanDetailScreen({super.key, required this.initialSale});

  final ChalanSale initialSale;

  @override
  State<ChalanDetailScreen> createState() => _ChalanDetailScreenState();
}

class _ChalanDetailScreenState extends State<ChalanDetailScreen> {
  late ChalanSale _sale;
  bool _refreshing = false;
  bool _mutated = false;

  @override
  void initState() {
    super.initState();
    _sale = widget.initialSale;
  }

  Future<void> _reloadSale() async {
    setState(() => _refreshing = true);
    try {
      final api = context.read<AuthProvider>().apiClient;
      final res = await api.dio.get<Map<String, dynamic>>(
        '/transactions/sales/${_sale.id}/',
      );
      if (mounted && res.data != null) {
        setState(() => _sale = ChalanSale.fromJson(res.data!));
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(ApiClient.extractError(e))),
        );
      }
    } finally {
      if (mounted) setState(() => _refreshing = false);
    }
  }

  Future<void> _openDeliveryUpdateSheet(String targetStatus) async {
    final auth = context.read<AuthProvider>();
    final deliveredByCtrl = TextEditingController(
      text: _sale.deliveredBy.isNotEmpty
          ? _sale.deliveredBy
          : (_sale.deliveryStaffName ?? auth.fullName),
    );
    final vehicleCtrl = TextEditingController(text: _sale.vehicleNo);
    var saving = false;
    String? errMsg;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.card,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            final isDelivered = targetStatus == 'DELIVERED';
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: (isDelivered ? AppColors.emerald : AppColors.info)
                              .withValues(alpha: 0.15),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Icon(
                          isDelivered
                              ? Icons.check_circle_rounded
                              : Icons.local_shipping_rounded,
                          color: isDelivered ? AppColors.emerald : AppColors.info,
                          size: 22,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isDelivered
                                  ? 'Mark Chalan Delivered'
                                  : 'Mark Chalan Dispatched',
                              style: const TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                                color: AppColors.textPrimary,
                              ),
                            ),
                            Text(
                              _sale.displayRef,
                              style: AppTheme.mono(
                                fontSize: 12,
                                color: AppColors.emeraldLight,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  if (errMsg != null) ...[
                    Container(
                      padding: const EdgeInsets.all(10),
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(
                        color: AppColors.danger.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: AppColors.danger.withValues(alpha: 0.4),
                        ),
                      ),
                      child: Text(
                        errMsg!,
                        style: const TextStyle(
                          fontSize: 12,
                          color: Color(0xFFFCA5A5),
                        ),
                      ),
                    ),
                  ],
                  TextField(
                    controller: deliveredByCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Delivered By (optional)',
                      hintText: 'Delivery staff name',
                      prefixIcon: Icon(
                        Icons.person_outline_rounded,
                        size: 20,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: vehicleCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Vehicle / Van No (optional)',
                      hintText: 'e.g. DM-TA-11-4520',
                      prefixIcon: Icon(
                        Icons.directions_car_outlined,
                        size: 20,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed:
                              saving ? null : () => Navigator.of(ctx).pop(),
                          child: const Text('Cancel'),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        flex: 2,
                        child: ElevatedButton(
                          onPressed: saving
                              ? null
                              : () async {
                                  setSheetState(() {
                                    saving = true;
                                    errMsg = null;
                                  });
                                  try {
                                    final api = auth.apiClient;
                                    final res = await api.dio
                                        .patch<Map<String, dynamic>>(
                                      '/transactions/sales/${_sale.id}/delivery/',
                                      data: {
                                        'delivery_status': targetStatus,
                                        'delivered_by':
                                            deliveredByCtrl.text.trim(),
                                        'vehicle_no': vehicleCtrl.text.trim(),
                                      },
                                    );
                                    if (!mounted || !ctx.mounted) return;
                                    if (res.data != null) {
                                      setState(() {
                                        _sale = ChalanSale.fromJson(res.data!);
                                        _mutated = true;
                                      });
                                    }
                                    context
                                        .read<NotificationProvider>()
                                        .pollUnreadCount();
                                    Navigator.of(ctx).pop();
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                        content: Text(
                                          '${_sale.displayRef} marked $targetStatus.',
                                        ),
                                      ),
                                    );
                                  } catch (e) {
                                    setSheetState(() {
                                      saving = false;
                                      errMsg = ApiClient.extractError(e);
                                    });
                                  }
                                },
                          child: saving
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Color(0xFF042217),
                                  ),
                                )
                              : Text(
                                  isDelivered
                                      ? 'Confirm Delivered'
                                      : 'Confirm Dispatched',
                                ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            );
          },
        );
      },
    );

    deliveredByCtrl.dispose();
    vehicleCtrl.dispose();
  }

  Future<void> _openQuickGrnSheet() async {
    final grnCtrl = TextEditingController(text: _sale.grnNumber);
    final poCtrl = TextEditingController(text: _sale.poNumber);
    final amountCtrl = TextEditingController(
      text: (_sale.grnReceivedAmount ?? _sale.totalAmount).toStringAsFixed(2),
    );
    final notesCtrl = TextEditingController(text: _sale.grnNotes);

    var saving = false;
    String? errMsg;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.card,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            final enteredAmount =
                double.tryParse(amountCtrl.text.trim()) ?? _sale.totalAmount;
            final discrepancy =
                (_sale.totalAmount - enteredAmount).clamp(0.0, double.infinity);

            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 18,
                bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: AppColors.emerald.withValues(alpha: 0.14),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: const Icon(
                            Icons.fact_check_rounded,
                            color: AppColors.emerald,
                            size: 22,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Quick GRN Entry',
                                style: TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w700,
                                  color: AppColors.textPrimary,
                                ),
                              ),
                              Text(
                                'Original Chalan: ৳${_bdt.format(_sale.totalAmount)} (preserved)',
                                style: AppTheme.mono(
                                  fontSize: 11.5,
                                  color: AppColors.emeraldLight,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    if (errMsg != null) ...[
                      Container(
                        padding: const EdgeInsets.all(10),
                        margin: const EdgeInsets.only(bottom: 12),
                        decoration: BoxDecoration(
                          color: AppColors.danger.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: AppColors.danger.withValues(alpha: 0.4),
                          ),
                        ),
                        child: Text(
                          errMsg!,
                          style: const TextStyle(
                            fontSize: 12,
                            color: Color(0xFFFCA5A5),
                          ),
                        ),
                      ),
                    ],
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: grnCtrl,
                            style: AppTheme.mono(fontSize: 13.5),
                            decoration: const InputDecoration(
                              labelText: 'GRN Number *',
                              hintText: 'e.g. GRN-SHW-2041',
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        IconButton.filled(
                          tooltip: 'Scan GRN Barcode',
                          onPressed: () async {
                            final scanned = await Navigator.of(ctx).push<String>(
                              MaterialPageRoute<String>(
                                builder: (_) => const BarcodeScannerScreen(
                                  title: 'Scan GRN Barcode',
                                  hintText: 'Align GRN barcode inside frame',
                                ),
                              ),
                            );
                            if (scanned != null && scanned.isNotEmpty) {
                              grnCtrl.text = scanned;
                              setSheetState(() {});
                            }
                          },
                          style: IconButton.styleFrom(
                            backgroundColor: AppColors.emerald,
                            foregroundColor: const Color(0xFF042217),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12),
                            ),
                            padding: const EdgeInsets.all(14),
                          ),
                          icon: const Icon(Icons.qr_code_scanner_rounded),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: poCtrl,
                      style: AppTheme.mono(fontSize: 13),
                      decoration: const InputDecoration(
                        labelText: 'PO Number (optional)',
                        hintText: 'PO-SHW-...',
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: amountCtrl,
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      style: AppTheme.mono(fontSize: 15),
                      onChanged: (_) => setSheetState(() {}),
                      decoration: const InputDecoration(
                        labelText: 'GRN Received Amount (৳) *',
                      ),
                    ),
                    if (discrepancy > 0.009) ...[
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: AppColors.amber.withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: AppColors.amber.withValues(alpha: 0.45),
                          ),
                        ),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.warning_amber_rounded,
                              color: AppColors.amber,
                              size: 18,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                'Shortage / Discrepancy: -৳${_bdt.format(discrepancy)}. Original Chalan amount (৳${_bdt.format(_sale.totalAmount)}) stays untouched.',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFFFDE68A),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    TextField(
                      controller: notesCtrl,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        labelText: 'GRN Notes (optional)',
                        hintText: 'Buyer remarks, short-receive details...',
                      ),
                    ),
                    const SizedBox(height: 18),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton(
                            onPressed:
                                saving ? null : () => Navigator.of(ctx).pop(),
                            child: const Text('Cancel'),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          flex: 2,
                          child: ElevatedButton.icon(
                            onPressed: saving
                                ? null
                                : () async {
                                    final grnNo = grnCtrl.text.trim();
                                    final amt =
                                        double.tryParse(amountCtrl.text.trim());
                                    if (grnNo.isEmpty) {
                                      setSheetState(
                                        () => errMsg = 'GRN Number is required.',
                                      );
                                      return;
                                    }
                                    if (amt == null || amt < 0) {
                                      setSheetState(
                                        () => errMsg =
                                            'Enter a valid GRN received amount.',
                                      );
                                      return;
                                    }
                                    setSheetState(() {
                                      saving = true;
                                      errMsg = null;
                                    });
                                    try {
                                      final api =
                                          context.read<AuthProvider>().apiClient;
                                      final res = await api.dio
                                          .post<Map<String, dynamic>>(
                                        '/transactions/sales/${_sale.id}/record-grn/',
                                        data: {
                                          'grn_number': grnNo,
                                          'grn_received_amount':
                                              amt.toStringAsFixed(2),
                                          'po_number': poCtrl.text.trim(),
                                          'grn_notes': notesCtrl.text.trim(),
                                        },
                                      );
                                      if (!mounted || !ctx.mounted) return;
                                      if (res.data != null) {
                                        setState(() {
                                          _sale =
                                              ChalanSale.fromJson(res.data!);
                                          _mutated = true;
                                        });
                                      }
                                      Navigator.of(ctx).pop();
                                      ScaffoldMessenger.of(context)
                                          .showSnackBar(
                                        SnackBar(
                                          content: Text(
                                            'GRN $grnNo recorded for ${_sale.displayRef}.',
                                          ),
                                        ),
                                      );
                                    } catch (e) {
                                      setSheetState(() {
                                        saving = false;
                                        errMsg = ApiClient.extractError(e);
                                      });
                                    }
                                  },
                            icon: saving
                                ? const SizedBox(
                                    width: 16,
                                    height: 16,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Color(0xFF042217),
                                    ),
                                  )
                                : const Icon(Icons.check_rounded, size: 18),
                            label: const Text('Save GRN'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );

    grnCtrl.dispose();
    poCtrl.dispose();
    amountCtrl.dispose();
    notesCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final soldDateStr =
        DateFormat('dd MMM yyyy, hh:mm a').format(_sale.soldAt.toLocal());
    final deliveryColor = switch (_sale.deliveryStatus) {
      'DELIVERED' => AppColors.emerald,
      'DISPATCHED' => AppColors.info,
      'RETURNED' => AppColors.danger,
      _ => AppColors.amber,
    };
    final grnColor = switch (_sale.grnStatus) {
      'RECEIVED' => AppColors.emerald,
      'DISCREPANCY' => AppColors.amber,
      _ => AppColors.danger,
    };

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) {
          Navigator.of(context).pop<bool>(_mutated);
        }
      },
      child: Scaffold(
        backgroundColor: AppColors.background,
        appBar: AppBar(
          title: Text(_sale.displayRef),
          leading: IconButton(
            icon: const Icon(Icons.arrow_back_rounded),
            onPressed: () => Navigator.of(context).pop<bool>(_mutated),
          ),
          actions: [
            IconButton(
              tooltip: 'Reload Chalan',
              onPressed: _refreshing ? null : _reloadSale,
              icon: _refreshing
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: AppColors.emerald,
                      ),
                    )
                  : const Icon(
                      Icons.refresh_rounded,
                      color: AppColors.emeraldLight,
                    ),
            ),
          ],
        ),
        body: RefreshIndicator(
          color: AppColors.emerald,
          backgroundColor: AppColors.card,
          onRefresh: _reloadSale,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 36),
            children: [
              // 1. Header & Status Badges
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        _StatusBadge(
                          label: 'Delivery: ${_sale.deliveryStatus}',
                          color: deliveryColor,
                        ),
                        _StatusBadge(
                          label: 'GRN: ${_sale.grnStatus}',
                          color: grnColor,
                        ),
                        _StatusBadge(
                          label: 'Bill: ${_sale.billSubmissionStatus}',
                          color: AppColors.info,
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Text(
                      _sale.customerName ?? 'Walk-in Customer',
                      style: const TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w800,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    if (_sale.outletName != null &&
                        _sale.outletName!.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        _sale.outletName!,
                        style: const TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          color: AppColors.emeraldLight,
                        ),
                      ),
                    ],
                    if (_sale.deliveryAddress.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        _sale.deliveryAddress,
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    const Divider(),
                    const SizedBox(height: 10),
                    _InfoRow(label: 'Chalan #', value: _sale.displayRef, mono: true),
                    _InfoRow(
                      label: 'Invoice #',
                      value: _sale.invoiceNumber,
                      mono: true,
                    ),
                    _InfoRow(
                      label: 'Field Order #',
                      value: _sale.fieldOrderNumber ?? '—',
                      mono: true,
                    ),
                    _InfoRow(
                      label: 'PO Number',
                      value: _sale.poNumber.isNotEmpty ? _sale.poNumber : '—',
                      mono: true,
                    ),
                    _InfoRow(
                      label: 'GRN Number',
                      value: _sale.grnNumber.isNotEmpty ? _sale.grnNumber : 'Pending',
                      mono: true,
                    ),
                    _InfoRow(
                      label: 'Top Sheet #',
                      value: _sale.topSheetNumber != null
                          ? '${_sale.topSheetNumber}${_sale.billSubmittedDate != null ? " (${_sale.billSubmittedDate})" : ""}'
                          : 'Not Submitted',
                      mono: true,
                    ),
                    _InfoRow(label: 'Date', value: soldDateStr),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // 2. 1-Tap Delivery & Quick GRN Actions
              Row(
                children: [
                  if (_sale.deliveryStatus != 'DELIVERED') ...[
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => _openDeliveryUpdateSheet('DISPATCHED'),
                        icon: const Icon(
                          Icons.local_shipping_outlined,
                          size: 17,
                          color: AppColors.info,
                        ),
                        label: const Text('Dispatched'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: ElevatedButton.icon(
                        onPressed: () => _openDeliveryUpdateSheet('DELIVERED'),
                        icon: const Icon(Icons.check_circle_outline, size: 17),
                        label: const Text('Delivered'),
                      ),
                    ),
                  ] else ...[
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => _openDeliveryUpdateSheet('DELIVERED'),
                        icon: const Icon(
                          Icons.edit_location_alt_outlined,
                          size: 17,
                          color: AppColors.emeraldLight,
                        ),
                        label: const Text('Update Delivery Info'),
                      ),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: 10),
              SizedBox(
                height: 48,
                child: ElevatedButton.icon(
                  onPressed: _openQuickGrnSheet,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: _sale.grnStatus == 'PENDING'
                        ? AppColors.amber
                        : AppColors.cardElevated,
                    foregroundColor: _sale.grnStatus == 'PENDING'
                        ? const Color(0xFF1F1300)
                        : AppColors.emeraldLight,
                  ),
                  icon: const Icon(Icons.fact_check_rounded, size: 18),
                  label: Text(
                    _sale.grnStatus == 'PENDING'
                        ? 'Enter Quick GRN'
                        : 'Edit GRN (${_sale.grnNumber})',
                  ),
                ),
              ),
              const SizedBox(height: 14),

              // 3. Financial Reconciliation (Original vs GRN)
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'AMOUNT & GRN RECONCILIATION',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.8,
                        color: AppColors.emeraldLight,
                      ),
                    ),
                    const SizedBox(height: 10),
                    _InfoRow(
                      label: 'Original Chalan Amount',
                      value: '৳${_bdt.format(_sale.totalAmount)}',
                      mono: true,
                    ),
                    _InfoRow(
                      label: 'GRN Received Amount',
                      value: _sale.grnReceivedAmount != null
                          ? '৳${_bdt.format(_sale.grnReceivedAmount!)}'
                          : 'Awaiting GRN',
                      mono: true,
                      valueColor: _sale.grnReceivedAmount != null
                          ? AppColors.emeraldLight
                          : AppColors.textMuted,
                    ),
                    if (_sale.grnDiscrepancyAmount > 0)
                      _InfoRow(
                        label: 'GRN Discrepancy',
                        value: '-৳${_bdt.format(_sale.grnDiscrepancyAmount)}',
                        mono: true,
                        valueColor: AppColors.amber,
                      ),
                    _InfoRow(
                      label: 'Paid / Due',
                      value:
                          '৳${_bdt.format(_sale.paidAmount)} / ৳${_bdt.format(_sale.dueAmount)}',
                      mono: true,
                      valueColor: _sale.dueAmount > 0
                          ? AppColors.amber
                          : AppColors.emerald,
                    ),
                    if (_sale.grnNotes.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(
                        'GRN Notes: ${_sale.grnNotes}',
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.textSecondary,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // 4. 3-Staff Audit Trail
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      '3-STAFF AUDIT TRAIL',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.8,
                        color: AppColors.emeraldLight,
                      ),
                    ),
                    const SizedBox(height: 10),
                    _InfoRow(
                      label: 'Order Taker',
                      value: _sale.orderTakerName ?? '—',
                    ),
                    _InfoRow(
                      label: 'Packer (Mal Namano)',
                      value: _sale.packerName ?? '—',
                    ),
                    _InfoRow(
                      label: 'Delivery Staff',
                      value: _sale.deliveryStaffName ??
                          (_sale.deliveredBy.isNotEmpty
                              ? _sale.deliveredBy
                              : '—'),
                    ),
                    if (_sale.vehicleNo.isNotEmpty)
                      _InfoRow(
                        label: 'Vehicle No',
                        value: _sale.vehicleNo,
                        mono: true,
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // 5. Itemized Products List
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'ITEMS (${_sale.items.length} SKUs • ${_sale.totalUnits} PCS)',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.8,
                        color: AppColors.emeraldLight,
                      ),
                    ),
                    const SizedBox(height: 10),
                    ..._sale.items.map((item) {
                      return Container(
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        decoration: const BoxDecoration(
                          border: Border(
                            bottom: BorderSide(color: AppColors.border),
                          ),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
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
                                  if (item.variantLabel.isNotEmpty)
                                    Text(
                                      item.variantLabel,
                                      style: const TextStyle(
                                        fontSize: 11.5,
                                        color: AppColors.textSecondary,
                                      ),
                                    ),
                                  Text(
                                    item.sku,
                                    style: AppTheme.mono(
                                      fontSize: 11,
                                      color: AppColors.emeraldLight,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                Text(
                                  '${item.quantity} × ৳${_bdt.format(item.unitPrice)}',
                                  style: AppTheme.mono(
                                    fontSize: 11.5,
                                    color: AppColors.textSecondary,
                                  ),
                                ),
                                Text(
                                  '৳${_bdt.format(item.lineTotal)}',
                                  style: AppTheme.mono(
                                    fontSize: 13.5,
                                    color: AppColors.emerald,
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      );
                    }),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _StatusBadge extends StatelessWidget {
  const _StatusBadge({required this.label, required this.color});

  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: color.withValues(alpha: 0.45)),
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

class _InfoRow extends StatelessWidget {
  const _InfoRow({
    required this.label,
    required this.value,
    this.mono = false,
    this.valueColor,
  });

  final String label;
  final String value;
  final bool mono;
  final Color? valueColor;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 145,
            child: Text(
              label,
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
              ),
            ),
          ),
          Expanded(
            child: Text(
              value,
              textAlign: TextAlign.right,
              style: mono
                  ? AppTheme.mono(
                      fontSize: 12,
                      color: valueColor ?? AppColors.textPrimary,
                    )
                  : TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: valueColor ?? AppColors.textPrimary,
                    ),
            ),
          ),
        ],
      ),
    );
  }
}
