import 'dart:async';

import 'package:flutter/foundation.dart';

import '../models/chalan_models.dart';
import '../network/api_client.dart';

class NotificationProvider extends ChangeNotifier {
  NotificationProvider({required this.apiClient});

  final ApiClient apiClient;

  List<AppNotificationModel> _items = [];
  int _unreadCount = 0;
  bool _loading = false;
  bool _markingAll = false;
  String? _error;
  Timer? _pollTimer;

  List<AppNotificationModel> get items => _items;
  int get unreadCount => _unreadCount;
  bool get loading => _loading;
  bool get markingAll => _markingAll;
  String? get error => _error;

  void startPolling() {
    _pollTimer?.cancel();
    pollUnreadCount();
    _pollTimer = Timer.periodic(
      const Duration(seconds: 30),
      (_) => pollUnreadCount(),
    );
  }

  void stopPolling() {
    _pollTimer?.cancel();
    _pollTimer = null;
  }

  void reset() {
    stopPolling();
    _items = [];
    _unreadCount = 0;
    _error = null;
    notifyListeners();
  }

  Future<void> pollUnreadCount() async {
    try {
      final response = await apiClient.dio.get<Map<String, dynamic>>(
        '/core/notifications/',
        queryParameters: {'unread_only': true, 'page_size': 1},
      );
      final data = response.data;
      if (data != null && data['unread_count'] is num) {
        final nextCount = (data['unread_count'] as num).toInt();
        if (nextCount != _unreadCount) {
          _unreadCount = nextCount;
          notifyListeners();
        }
      }
    } catch (_) {
      // ignore background poll errors
    }
  }

  Future<void> fetchNotifications({
    bool unreadOnly = false,
    String? notificationType,
  }) async {
    _loading = true;
    _error = null;
    notifyListeners();

    try {
      final params = <String, dynamic>{'page_size': 100};
      if (unreadOnly) params['unread_only'] = true;
      if (notificationType != null && notificationType.isNotEmpty) {
        params['notification_type'] = notificationType;
      }

      final response = await apiClient.dio.get<Map<String, dynamic>>(
        '/core/notifications/',
        queryParameters: params,
      );
      final data = response.data ?? <String, dynamic>{};
      final rawList = data['results'];
      final parsed = <AppNotificationModel>[];
      if (rawList is List) {
        for (final entry in rawList) {
          if (entry is Map) {
            parsed.add(
              AppNotificationModel.fromJson(Map<String, dynamic>.from(entry)),
            );
          }
        }
      }
      _items = parsed;
      if (data['unread_count'] is num) {
        _unreadCount = (data['unread_count'] as num).toInt();
      }
    } catch (e) {
      _error = ApiClient.extractError(
        e,
        fallback: 'Failed to load notifications.',
      );
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<bool> markRead(AppNotificationModel item) async {
    if (item.isRead) return true;
    try {
      await apiClient.dio.post<Map<String, dynamic>>(
        '/core/notifications/${item.id}/mark-read/',
      );
      _items = _items
          .map((n) => n.id == item.id ? n.copyWith(isRead: true) : n)
          .toList();
      _unreadCount = (_unreadCount - 1).clamp(0, 99999);
      notifyListeners();
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<int?> markAllRead() async {
    if (_markingAll) return null;
    _markingAll = true;
    notifyListeners();
    try {
      final response = await apiClient.dio.post<Map<String, dynamic>>(
        '/core/notifications/mark-all-read/',
      );
      final count = (response.data?['marked_count'] as num?)?.toInt() ?? 0;
      _items = _items.map((n) => n.copyWith(isRead: true)).toList();
      _unreadCount = 0;
      _markingAll = false;
      notifyListeners();
      return count;
    } catch (_) {
      _markingAll = false;
      notifyListeners();
      return null;
    }
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    super.dispose();
  }
}
