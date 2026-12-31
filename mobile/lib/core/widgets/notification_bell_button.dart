import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../features/notifications/notifications_screen.dart';
import '../providers/notification_provider.dart';
import '../theme/app_theme.dart';

class NotificationBellButton extends StatelessWidget {
  const NotificationBellButton({super.key});

  @override
  Widget build(BuildContext context) {
    final unread = context.select<NotificationProvider, int>(
      (p) => p.unreadCount,
    );

    return IconButton(
      tooltip: 'Notifications',
      onPressed: () {
        Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) => const NotificationsScreen(),
          ),
        );
      },
      icon: Badge(
        isLabelVisible: unread > 0,
        backgroundColor: AppColors.danger,
        textColor: Colors.white,
        label: Text(
          unread > 99 ? '99+' : '$unread',
          style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700),
        ),
        child: const Icon(
          Icons.notifications_outlined,
          color: AppColors.textPrimary,
          size: 22,
        ),
      ),
    );
  }
}
