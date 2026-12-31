import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';

import '../models/auth_models.dart';
import '../network/api_client.dart';
import '../network/api_config.dart';

enum AuthStatus {
  checking,
  unauthenticated,
  mustChangePassword,
  authenticated,
}

class LoginResult {
  const LoginResult({
    required this.success,
    this.errorMessage,
    this.lockoutMinutes,
  });

  final bool success;
  final String? errorMessage;
  final int? lockoutMinutes;
}

class AuthProvider extends ChangeNotifier {
  AuthProvider({
    required this.apiConfig,
    required this.apiClient,
  }) {
    apiClient.onForcedLogout = _handleForcedLogout;
  }

  final ApiConfig apiConfig;
  final ApiClient apiClient;

  AuthStatus _status = AuthStatus.checking;
  UserSummary? _user;
  StaffProfile? _staffProfile;
  bool _mustChangePassword = false;
  bool _busy = false;
  String? _sessionNotice;

  AuthStatus get status => _status;
  UserSummary? get user => _user;
  StaffProfile? get staffProfile => _staffProfile;
  bool get mustChangePassword => _mustChangePassword;
  bool get isBusy => _busy;
  String? get sessionNotice => _sessionNotice;

  String get role => _staffProfile?.role ?? 'CASHIER';
  String get staffId => _staffProfile?.id ?? '';
  String get fullName => _user?.displayName ?? 'Staff';
  String get phone => _staffProfile?.phone ?? '';
  String get baseUrl => apiConfig.baseUrl;

  void clearSessionNotice() {
    if (_sessionNotice != null) {
      _sessionNotice = null;
      notifyListeners();
    }
  }

  Future<void> initialize() async {
    _status = AuthStatus.checking;
    notifyListeners();

    await apiConfig.load();
    apiClient.syncBaseUrl();
    // Smart auto-connect: quietly verify saved URL or fall back to USB/Emulator
    await apiClient.discoverAndSetWorkingServer();

    final access = await apiClient.getAccessToken();
    if (access == null || access.isEmpty) {
      _status = AuthStatus.unauthenticated;
      notifyListeners();
      return;
    }

    final ok = await fetchMe();
    if (!ok) {
      await apiClient.clearTokens();
      _user = null;
      _staffProfile = null;
      _mustChangePassword = false;
      _status = AuthStatus.unauthenticated;
      notifyListeners();
    }
  }

  Future<void> updateServerUrl(String newUrl) async {
    await apiConfig.setBaseUrl(newUrl);
    apiClient.syncBaseUrl();
    notifyListeners();
  }

  Future<ServerProbeResult> testServerUrl(String rawUrl) {
    return apiClient.testServerUrl(rawUrl);
  }

  Future<ServerProbeResult?> discoverAndSetWorkingServer() async {
    final result = await apiClient.discoverAndSetWorkingServer();
    if (result != null) {
      notifyListeners();
    }
    return result;
  }

  Future<LoginResult> login({
    required String identifier,
    required String password,
  }) async {
    _busy = true;
    _sessionNotice = null;
    notifyListeners();

    Future<Response<Map<String, dynamic>>> sendLogin() {
      return apiClient.dio.post<Map<String, dynamic>>(
        '/auth/login/',
        data: {
          'identifier': identifier.trim(),
          'password': password,
        },
      );
    }

    try {
      Response<Map<String, dynamic>> response;
      try {
        response = await sendLogin();
      } on DioException catch (firstErr) {
        if (ApiClient.isNetworkError(firstErr)) {
          final discovered = await apiClient.discoverAndSetWorkingServer();
          if (discovered != null && discovered.reachable) {
            response = await sendLogin();
          } else {
            rethrow;
          }
        } else {
          rethrow;
        }
      }

      final data = response.data ?? <String, dynamic>{};
      final access = data['access']?.toString() ?? '';
      final refresh = data['refresh']?.toString() ?? '';
      if (access.isEmpty || refresh.isEmpty) {
        _busy = false;
        notifyListeners();
        return const LoginResult(
          success: false,
          errorMessage: 'Server returned an invalid authentication payload.',
        );
      }

      await apiClient.saveTokens(access: access, refresh: refresh);
      _applyProfilePayload(data);
      _busy = false;
      notifyListeners();
      return const LoginResult(success: true);
    } on DioException catch (e) {
      _busy = false;
      notifyListeners();

      final statusCode = e.response?.statusCode;
      final body = e.response?.data;

      if (statusCode == 429) {
        final mins = body is Map && body['remaining_minutes'] is num
            ? (body['remaining_minutes'] as num).toInt()
            : 10;
        final msg = body is Map && body['detail'] != null
            ? body['detail'].toString()
            : 'Account locked due to too many failed attempts. Try again in $mins minute(s).';
        return LoginResult(
          success: false,
          errorMessage: msg,
          lockoutMinutes: mins,
        );
      }

      return LoginResult(
        success: false,
        errorMessage: ApiClient.extractError(
          e,
          fallback: 'Invalid username/phone or password.',
        ),
      );
    } catch (_) {
      _busy = false;
      notifyListeners();
      return const LoginResult(
        success: false,
        errorMessage: 'Unable to sign in right now. Please try again.',
      );
    }
  }

  Future<bool> fetchMe() async {
    try {
      final response = await apiClient.dio.get<Map<String, dynamic>>(
        '/core/me/',
      );
      final data = response.data;
      if (data == null) return false;
      _applyProfilePayload(data);
      notifyListeners();
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<String> requestPasswordReset(String identifier) async {
    final response = await apiClient.dio.post<Map<String, dynamic>>(
      '/core/auth/forgot-password/',
      data: {'identifier': identifier.trim()},
    );
    return response.data?['detail']?.toString() ??
        'SuperAdmin has been notified to reset your password.';
  }

  Future<String?> changePassword({
    String? currentPassword,
    required String newPassword,
    String? posPin,
  }) async {
    _busy = true;
    notifyListeners();
    try {
      await apiClient.dio.post<Map<String, dynamic>>(
        '/core/auth/change-password/',
        data: {
          if (currentPassword != null && currentPassword.isNotEmpty)
            'current_password': currentPassword,
          'new_password': newPassword,
          if (posPin != null && posPin.trim().isNotEmpty)
            'pos_pin': posPin.trim(),
        },
      );
      await fetchMe();
      _busy = false;
      notifyListeners();
      return null;
    } catch (e) {
      _busy = false;
      notifyListeners();
      return ApiClient.extractError(
        e,
        fallback: 'Could not update password. Please verify your inputs.',
      );
    }
  }

  Future<void> logout({String? notice}) async {
    await apiClient.clearTokens();
    _user = null;
    _staffProfile = null;
    _mustChangePassword = false;
    _sessionNotice = notice;
    _status = AuthStatus.unauthenticated;
    notifyListeners();
  }

  void _handleForcedLogout() {
    if (_status == AuthStatus.unauthenticated) return;
    _user = null;
    _staffProfile = null;
    _mustChangePassword = false;
    _sessionNotice =
        'Your session ended or your account was deactivated. Please sign in again.';
    _status = AuthStatus.unauthenticated;
    notifyListeners();
  }

  void _applyProfilePayload(Map<String, dynamic> data) {
    final userRaw = data['user'];
    final profileRaw = data['staff_profile'];
    if (userRaw is Map) {
      _user = UserSummary.fromJson(Map<String, dynamic>.from(userRaw));
    }
    if (profileRaw is Map) {
      _staffProfile = StaffProfile.fromJson(
        Map<String, dynamic>.from(profileRaw),
      );
    }
    _mustChangePassword = (data['must_change_password'] as bool?) ??
        (_staffProfile?.mustChangePassword ?? false);

    if (_mustChangePassword) {
      _status = AuthStatus.mustChangePassword;
    } else {
      _status = AuthStatus.authenticated;
    }
  }
}
