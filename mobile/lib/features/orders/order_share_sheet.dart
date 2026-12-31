import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:share_plus/share_plus.dart';

import '../../core/models/order_models.dart';
import '../../core/theme/app_theme.dart';

final _bdtFormat = NumberFormat('#,##0.##', 'en_IN');

String formatFieldOrderShareText(FieldOrder order) {
  final dateStr = DateFormat('dd MMM yyyy, hh:mm a').format(
    order.createdAt.toLocal(),
  );
  final lines = <String>[
    'CottonKing Field Order',
    '=========================',
    'Order #: ${order.orderNumber}',
    'Date: $dateStr',
    'Client: ${order.customerName}',
    if (order.outletName != null && order.outletName!.isNotEmpty)
      'Showroom/Outlet: ${order.outletName}',
    if (order.outletAddress != null && order.outletAddress!.isNotEmpty)
      'Address: ${order.outletAddress}',
    if (order.poNumber.isNotEmpty) 'PO #: ${order.poNumber}',
    if (order.orderTakerName != null && order.orderTakerName!.isNotEmpty)
      'Order Taker: ${order.orderTakerName}',
    if (order.chalanNumbers.isNotEmpty)
      'Chalan #: ${order.chalanNumbers.join(', ')}',
    '-------------------------',
    'Items (${order.items.length} SKUs / ${order.totalUnits} pcs):',
  ];

  for (var i = 0; i < order.items.length; i++) {
    final item = order.items[i];
    final variantStr =
        item.variantLabel.isNotEmpty ? ' (${item.variantLabel})' : '';
    lines.add(
      '${i + 1}. ${item.productName}$variantStr — ${item.quantity} pcs @ ৳${_bdtFormat.format(item.tradePrice)} = ৳${_bdtFormat.format(item.lineTotal)}',
    );
  }

  lines.add('-------------------------');
  lines.add(
    'Est. Total (TP): ৳${_bdtFormat.format(order.totalEstimatedAmount)}',
  );
  if (order.notes.isNotEmpty) {
    lines.add('Notes: ${order.notes}');
  }

  return lines.join('\n');
}

Future<void> showOrderShareSheet(
  BuildContext context, {
  required FieldOrder order,
  bool isJustPosted = true,
}) async {
  final summaryText = formatFieldOrderShareText(order);

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.card,
    builder: (ctx) {
      return SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: 16),
                  decoration: BoxDecoration(
                    color: AppColors.border,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
              ),
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.emerald.withValues(alpha: 0.15),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: AppColors.emerald.withValues(alpha: 0.4),
                      ),
                    ),
                    child: Icon(
                      isJustPosted
                          ? Icons.check_circle_rounded
                          : Icons.receipt_long_rounded,
                      color: AppColors.emerald,
                      size: 24,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          isJustPosted ? 'Order Posted!' : 'Order Summary',
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w800,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        Text(
                          order.orderNumber,
                          style: AppTheme.mono(
                            fontSize: 13,
                            color: AppColors.emeraldLight,
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    onPressed: () => Navigator.of(ctx).pop(),
                    icon: const Icon(
                      Icons.close_rounded,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 280),
                child: Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: SingleChildScrollView(
                    child: SelectableText(
                      summaryText,
                      style: AppTheme.mono(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w400,
                        color: AppColors.textPrimary,
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              ElevatedButton.icon(
                onPressed: () async {
                  await Share.share(
                    summaryText,
                    subject: 'CottonKing Order ${order.orderNumber}',
                  );
                },
                icon: const Icon(Icons.share_rounded, size: 18),
                label: const Text('Share via WhatsApp / Imo / Apps'),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () async {
                        await Clipboard.setData(
                          ClipboardData(text: summaryText),
                        );
                        if (!ctx.mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text('Order summary copied to clipboard.'),
                          ),
                        );
                      },
                      icon: const Icon(Icons.copy_rounded, size: 16),
                      label: const Text('Copy Text'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => Navigator.of(ctx).pop(),
                      child: const Text('Done'),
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
}
