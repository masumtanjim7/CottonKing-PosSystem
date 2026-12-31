import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../../core/models/chalan_models.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/notification_provider.dart';
import '../../core/theme/app_theme.dart';

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  String _filter = 'ALL';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final notif = context.read<NotificationProvider>();
    await notif.fetchNotifications(
      unreadOnly: _filter == 'UNREAD',
      notificationType: switch (_filter) {
        'NEW_ORDER' => 'NEW_ORDER',
        'RETURN_PENDING' => 'RETURN_PENDING',
        'PASSWORD_RESET_REQUEST' => 'PASSWORD_RESET_REQUEST',
        _ => null,
      },
    );
  }

  Future<void> _setFilter(String next) async {
    setState(() => _filter = next);
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final notif = context.watch<NotificationProvider>();
    final auth = context.watch<AuthProvider>();
    final isSuperAdmin =
        auth.role == 'SUPERADMIN' || (auth.user?.isSuperuser ?? false);

    final displayed = _filter == 'LOW_STOCK'
        ? notif.items
            .where(
              (n) =>
                  n.notificationType == 'LOW_STOCK' ||
                  n.notificationType == 'OUT_OF_STOCK',
            )
            .toList()
        : notif.items;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [
          if (notif.unreadCount > 0)
            TextButton.icon(
              onPressed: notif.markingAll
                  ? null
                  : () async {
                      final count = await notif.markAllRead();
                      if (count != null && context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text('Marked $count alerts as read.'),
                          ),
                        );
                      }
                    },
              icon: const Icon(
                Icons.done_all_rounded,
                size: 17,
                color: AppColors.emeraldLight,
              ),
              label: const Text(
                'Mark All Read',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: AppColors.emeraldLight,
                ),
              ),
            ),
        ],
      ),
      body: RefreshIndicator(
        color: AppColors.emerald,
        backgroundColor: AppColors.card,
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _FilterChipBtn(
                    label: 'All',
                    selected: _filter == 'ALL',
                    onTap: () => _setFilter('ALL'),
                  ),
                  const SizedBox(width: 8),
                  _FilterChipBtn(
                    label: 'Unread (${notif.unreadCount})',
                    selected: _filter == 'UNREAD',
                    onTap: () => _setFilter('UNREAD'),
                  ),
                  const SizedBox(width: 8),
                  _FilterChipBtn(
                    label: 'Low Stock',
                    selected: _filter == 'LOW_STOCK',
                    onTap: () => _setFilter('LOW_STOCK'),
                  ),
                  const SizedBox(width: 8),
                  _FilterChipBtn(
                    label: 'New Orders',
                    selected: _filter == 'NEW_ORDER',
                    onTap: () => _setFilter('NEW_ORDER'),
                  ),
                  const SizedBox(width: 8),
                  _FilterChipBtn(
                    label: 'Returns',
                    selected: _filter == 'RETURN_PENDING',
                    onTap: () => _setFilter('RETURN_PENDING'),
                  ),
                  if (isSuperAdmin) ...[
                    const SizedBox(width: 8),
                    _FilterChipBtn(
                      label: 'Password Resets',
                      selected: _filter == 'PASSWORD_RESET_REQUEST',
                      onTap: () => _setFilter('PASSWORD_RESET_REQUEST'),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 14),
            if (notif.error != null)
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
                  notif.error!,
                  style: const TextStyle(
                    fontSize: 12,
                    color: Color(0xFFFCA5A5),
                  ),
                ),
              ),
            if (notif.loading && displayed.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 48),
                child: Center(
                  child: CircularProgressIndicator(color: AppColors.emerald),
                ),
              )
            else if (displayed.isEmpty)
              Container(
                padding: const EdgeInsets.all(36),
                decoration: BoxDecoration(
                  color: AppColors.card,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: AppColors.border),
                ),
                child: const Column(
                  children: [
                    Icon(
                      Icons.notifications_none_rounded,
                      size: 40,
                      color: AppColors.textMuted,
                    ),
                    SizedBox(height: 8),
                    Text(
                      'All caught up!',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    SizedBox(height: 4),
                    Text(
                      'No alerts match this filter right now.',
                      style: TextStyle(
                        fontSize: 12.5,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ],
                ),
              )
            else
              ...displayed.map((item) => _NotificationTile(
                    item: item,
                    onTap: () => notif.markRead(item),
                  )),
          ],
        ),
      ),
    );
  }
}

class _FilterChipBtn extends StatelessWidget {
  const _FilterChipBtn({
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
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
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
            fontSize: 12,
            fontWeight: FontWeight.w700,
            color: selected ? const Color(0xFF042217) : AppColors.textSecondary,
          ),
        ),
      ),
    );
  }
}

class _NotificationTile extends StatelessWidget {
  const _NotificationTile({required this.item, required this.onTap});

  final AppNotificationModel item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final (icon, color) = switch (item.notificationType) {
      'OUT_OF_STOCK' => (Icons.error_outline_rounded, AppColors.danger),
      'LOW_STOCK' => (Icons.warning_amber_rounded, AppColors.amber),
      'NEW_ORDER' => (Icons.assignment_turned_in_outlined, AppColors.emerald),
      'RETURN_PENDING' => (Icons.assignment_return_outlined, Colors.orange),
      'PASSWORD_RESET_REQUEST' => (Icons.key_rounded, Colors.purpleAccent),
      _ => (Icons.local_shipping_outlined, AppColors.info),
    };
    final dateStr = DateFormat('dd MMM, hh:mm a').format(
      item.createdAt.toLocal(),
    );

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: item.isRead
              ? AppColors.card.withValues(alpha: 0.72)
              : AppColors.cardElevated,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: item.isRead
                ? AppColors.border
                : AppColors.emerald.withValues(alpha: 0.45),
          ),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(9),
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.14),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: color.withValues(alpha: 0.35)),
              ),
              child: Icon(icon, color: color, size: 19),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          item.title,
                          style: const TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w700,
                            color: AppColors.textPrimary,
                          ),
                        ),
                      ),
                      if (!item.isRead)
                        Container(
                          width: 8,
                          height: 8,
                          decoration: const BoxDecoration(
                            color: AppColors.emerald,
                            shape: BoxShape.circle,
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    item.message,
                    style: const TextStyle(
                      fontSize: 12.5,
                      height: 1.35,
                      color: AppColors.textSecondary,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    dateStr,
                    style: const TextStyle(
                      fontSize: 11,
                      color: AppColors.textMuted,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
