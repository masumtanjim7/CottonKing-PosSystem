import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../../core/models/order_models.dart';
import '../../core/providers/order_provider.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/notification_bell_button.dart';
import 'order_share_sheet.dart';

final _bdt = NumberFormat('#,##0.##', 'en_IN');

class MyOrdersScreen extends StatefulWidget {
  const MyOrdersScreen({super.key});

  @override
  State<MyOrdersScreen> createState() => _MyOrdersScreenState();
}

class _MyOrdersScreenState extends State<MyOrdersScreen> {
  String _selectedFilter = 'ALL';

  Future<void> _applyFilter(String filter) async {
    setState(() => _selectedFilter = filter);
    await context.read<OrderProvider>().refreshServerOrders(
          statusFilter: filter,
        );
  }

  Future<void> _syncNow() async {
    final orders = context.read<OrderProvider>();
    final res = await orders.syncOfflineOrders();
    if (!mounted) return;
    if (res.syncedCount > 0 && res.failedCount == 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Synced ${res.syncedCount} offline order(s) to CottonKing server!',
          ),
        ),
      );
    } else if (res.failedCount > 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Synced ${res.syncedCount}, failed ${res.failedCount}: ${res.lastError ?? "Check connection"}',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final orders = context.watch<OrderProvider>();
    final drafts = orders.offlineDrafts;
    final serverOrders = orders.serverOrders;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('My Orders'),
        actions: [
          IconButton(
            tooltip: 'Refresh Orders',
            onPressed: orders.loadingOrders
                ? null
                : () => orders.refreshServerOrders(
                      statusFilter: _selectedFilter,
                    ),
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
        onRefresh: () => orders.refreshServerOrders(
          statusFilter: _selectedFilter,
        ),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            // 1. Offline Draft Queue Banner & Cards
            if (drafts.isNotEmpty) ...[
              Container(
                padding: const EdgeInsets.all(14),
                margin: const EdgeInsets.only(bottom: 12),
                decoration: BoxDecoration(
                  color: AppColors.amber.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: AppColors.amber.withValues(alpha: 0.45),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const Icon(
                          Icons.cloud_upload_rounded,
                          color: AppColors.amber,
                          size: 20,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            '${drafts.length} Offline Order${drafts.length == 1 ? "" : "s"} Pending Sync',
                            style: const TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w700,
                              color: Color(0xFFFDE68A),
                            ),
                          ),
                        ),
                        ElevatedButton(
                          onPressed: orders.syncingQueue ? null : _syncNow,
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.amber,
                            foregroundColor: const Color(0xFF1F1300),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 8,
                            ),
                            minimumSize: Size.zero,
                          ),
                          child: orders.syncingQueue
                              ? const SizedBox(
                                  width: 14,
                                  height: 14,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Color(0xFF1F1300),
                                  ),
                                )
                              : const Text(
                                  'Sync Now',
                                  style: TextStyle(fontSize: 12),
                                ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    ...drafts.map((draft) {
                      return Container(
                        margin: const EdgeInsets.only(top: 6),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: AppColors.card,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: AppColors.amber.withValues(alpha: 0.3),
                          ),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    draft.outletName ?? draft.customerName,
                                    style: const TextStyle(
                                      fontSize: 13.5,
                                      fontWeight: FontWeight.w700,
                                      color: AppColors.textPrimary,
                                    ),
                                  ),
                                  Text(
                                    '${draft.items.length} SKU • ${draft.totalUnits} pcs • ৳${_bdt.format(draft.totalEstimatedAmount)}',
                                    style: AppTheme.mono(
                                      fontSize: 11.5,
                                      color: AppColors.amber,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            IconButton(
                              tooltip: 'Delete Draft',
                              onPressed: () =>
                                  orders.deleteOfflineDraft(draft.localId),
                              icon: const Icon(
                                Icons.delete_outline_rounded,
                                color: AppColors.danger,
                                size: 18,
                              ),
                            ),
                          ],
                        ),
                      );
                    }),
                  ],
                ),
              ),
            ],

            // 2. Filter Chips
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _FilterPill(
                    label: 'All',
                    selected: _selectedFilter == 'ALL',
                    onTap: () => _applyFilter('ALL'),
                  ),
                  const SizedBox(width: 8),
                  _FilterPill(
                    label: 'Pending',
                    selected: _selectedFilter == 'PENDING',
                    onTap: () => _applyFilter('PENDING'),
                  ),
                  const SizedBox(width: 8),
                  _FilterPill(
                    label: 'Fulfilled',
                    selected: _selectedFilter == 'FULFILLED',
                    onTap: () => _applyFilter('FULFILLED'),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),

            if (orders.ordersError != null) ...[
              Container(
                padding: const EdgeInsets.all(12),
                margin: const EdgeInsets.only(bottom: 12),
                decoration: BoxDecoration(
                  color: AppColors.danger.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: AppColors.danger.withValues(alpha: 0.35),
                  ),
                ),
                child: Text(
                  orders.ordersError!,
                  style: const TextStyle(
                    fontSize: 12,
                    color: Color(0xFFFCA5A5),
                  ),
                ),
              ),
            ],

            if (orders.loadingOrders && serverOrders.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 48),
                child: Center(
                  child: CircularProgressIndicator(color: AppColors.emerald),
                ),
              )
            else if (serverOrders.isEmpty)
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 40,
                ),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: AppColors.border),
                ),
                child: const Column(
                  children: [
                    Icon(
                      Icons.assignment_outlined,
                      size: 40,
                      color: AppColors.textMuted,
                    ),
                    SizedBox(height: 10),
                    Text(
                      'No orders found',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    SizedBox(height: 4),
                    Text(
                      'Field orders you post will appear here with live fulfillment status.',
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
              ...serverOrders.map((order) => _OrderCard(order: order)),
          ],
        ),
      ),
    );
  }
}

class _FilterPill extends StatelessWidget {
  const _FilterPill({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(20),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        decoration: BoxDecoration(
          color: selected ? AppColors.emerald : AppColors.card,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: selected ? AppColors.emerald : AppColors.border,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 12.5,
            fontWeight: FontWeight.w700,
            color: selected ? const Color(0xFF042217) : AppColors.textSecondary,
          ),
        ),
      ),
    );
  }
}

class _OrderCard extends StatelessWidget {
  const _OrderCard({required this.order});

  final FieldOrder order;

  @override
  Widget build(BuildContext context) {
    final statusColor = switch (order.status) {
      'FULFILLED' => AppColors.emerald,
      'CANCELLED' => AppColors.danger,
      _ => AppColors.amber,
    };
    final dateStr = DateFormat('dd MMM, hh:mm a').format(
      order.createdAt.toLocal(),
    );

    return InkWell(
      onTap: () => showOrderShareSheet(
        context,
        order: order,
        isJustPosted: false,
      ),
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
                  order.orderNumber,
                  style: AppTheme.mono(
                    fontSize: 13,
                    color: AppColors.emeraldLight,
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: statusColor.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: statusColor.withValues(alpha: 0.4),
                    ),
                  ),
                  child: Text(
                    order.status,
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                      color: statusColor,
                    ),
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
            const SizedBox(height: 8),
            Text(
              order.outletName != null && order.outletName!.isNotEmpty
                  ? '${order.customerName} — ${order.outletName}'
                  : order.customerName,
              style: const TextStyle(
                fontSize: 14.5,
                fontWeight: FontWeight.w700,
                color: AppColors.textPrimary,
              ),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                if (order.poNumber.isNotEmpty)
                  _MetaChip(label: 'PO: ${order.poNumber}'),
                if (order.chalanNumbers.isNotEmpty)
                  _MetaChip(
                    label: 'Chalan: ${order.chalanNumbers.join(', ')}',
                    accent: AppColors.emerald,
                  ),
                _MetaChip(
                  label: '${order.items.length} SKUs • ${order.totalUnits} pcs',
                ),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Est. TP: ৳${_bdt.format(order.totalEstimatedAmount)}',
                  style: AppTheme.mono(
                    fontSize: 14,
                    color: AppColors.textPrimary,
                  ),
                ),
                const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      Icons.share_rounded,
                      size: 14,
                      color: AppColors.emeraldLight,
                    ),
                    SizedBox(width: 4),
                    Text(
                      'View & Share',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: AppColors.emeraldLight,
                      ),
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

class _MetaChip extends StatelessWidget {
  const _MetaChip({required this.label, this.accent});

  final String label;
  final Color? accent;

  @override
  Widget build(BuildContext context) {
    final c = accent ?? AppColors.textSecondary;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: AppColors.background,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: accent != null ? accent!.withValues(alpha: 0.4) : AppColors.border,
        ),
      ),
      child: Text(
        label,
        style: AppTheme.mono(fontSize: 10.5, color: c),
      ),
    );
  }
}
