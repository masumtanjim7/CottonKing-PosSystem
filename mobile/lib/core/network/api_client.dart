import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api_config.dart';

class ApiClient {
  ApiClient({
    required this.config,
    FlutterSecureStorage? storage,
  }) : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(encryptedSharedPreferences: true),
            ) {
    _dio = Dio(
      BaseOptions(
        baseUrl: config.baseUrl,
        connectTimeout: const Duration(seconds: 12),
        receiveTimeout: const Duration(seconds: 20),
        sendTimeout: const Duration(seconds: 15),
        headers: const {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
      ),
    );
    _attachInterceptors();
  }

  static const String _keyAccess = 'ck_jwt_access';
  static const String _keyRefresh = 'ck_jwt_refresh';

  final ApiConfig config;
  final FlutterSecureStorage _storage;
  late final Dio _dio;

  VoidCallback? onForcedLogout;
  Completer<String?>? _refreshCompleter;

  Dio get dio => _dio;

  void syncBaseUrl() {
    _dio.options.baseUrl = config.baseUrl;
  }

  /// Fast 2-second connectivity probe against a candidate CottonKing API URL.
  Future<ServerProbeResult> testServerUrl(
    String rawUrl, {
    Duration timeout = const Duration(seconds: 2),
  }) async {
    final normalized = ApiConfig.normalizeBaseUrl(rawUrl);
    final stopwatch = Stopwatch()..start();
    final probeDio = Dio(
      BaseOptions(
        baseUrl: normalized,
        connectTimeout: timeout,
        receiveTimeout: timeout,
        sendTimeout: timeout,
        validateStatus: (_) => true,
        headers: const {'Accept': 'application/json'},
      ),
    );

    try {
      final response = await probeDio.get<dynamic>('/auth/login/');
      stopwatch.stop();
      final code = response.statusCode ?? 0;

      // DRF /api/v1/auth/login/ accepts POST only, so GET returns 405 with JSON
      // instantaneously without touching the DB. Also accept 200/401/403.
      final isValidApi =
          code == 200 || code == 401 || code == 403 || code == 405;
      if (isValidApi) {
        return ServerProbeResult(
          reachable: true,
          url: normalized,
          latencyMs: stopwatch.elapsedMilliseconds,
          statusCode: code,
          message: 'Connected (${stopwatch.elapsedMilliseconds} ms)',
        );
      }

      return ServerProbeResult(
        reachable: false,
        url: normalized,
        latencyMs: stopwatch.elapsedMilliseconds,
        statusCode: code,
        message: 'Unexpected HTTP $code from $normalized (check /api/v1 path).',
      );
    } on DioException catch (e) {
      stopwatch.stop();
      if (e.type == DioExceptionType.connectionTimeout ||
          e.type == DioExceptionType.receiveTimeout ||
          e.type == DioExceptionType.sendTimeout) {
        return ServerProbeResult(
          reachable: false,
          url: normalized,
          message: 'Timed out after ${timeout.inSeconds}s reaching $normalized.',
        );
      }
      final reason = e.error is SocketException
          ? (e.error as SocketException).message
          : (e.message ?? 'Connection failed');
      return ServerProbeResult(
        reachable: false,
        url: normalized,
        message: 'Cannot connect to $normalized: $reason',
      );
    } catch (e) {
      stopwatch.stop();
      return ServerProbeResult(
        reachable: false,
        url: normalized,
        message: 'Connection error: $e',
      );
    } finally {
      probeDio.close(force: true);
    }
  }

  /// Probes saved URL first, then USB (127.0.0.1:8000) and Emulator (10.0.2.2:8000)
  /// with a fast 2-second timeout, automatically switching to whichever responds.
  Future<ServerProbeResult?> discoverAndSetWorkingServer({
    Duration timeout = const Duration(seconds: 2),
  }) async {
    for (final candidate in config.autoConnectCandidates) {
      final result = await testServerUrl(candidate, timeout: timeout);
      if (result.reachable) {
        if (config.baseUrl != result.url) {
          await config.setBaseUrl(result.url);
        }
        syncBaseUrl();
        return result;
      }
    }
    return null;
  }

  Future<String?> getAccessToken() => _storage.read(key: _keyAccess);

  Future<String?> getRefreshToken() => _storage.read(key: _keyRefresh);

  Future<void> saveTokens({
    required String access,
    required String refresh,
  }) async {
    await _storage.write(key: _keyAccess, value: access);
    await _storage.write(key: _keyRefresh, value: refresh);
  }

  Future<void> clearTokens() async {
    await _storage.delete(key: _keyAccess);
    await _storage.delete(key: _keyRefresh);
  }

  bool _isAuthPublicEndpoint(String path) {
    return path.contains('/auth/login') ||
        path.contains('/auth/token') ||
        path.contains('/auth/refresh') ||
        path.contains('/auth/forgot-password');
  }

  void _attachInterceptors() {
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          options.baseUrl = config.baseUrl;
          if (!_isAuthPublicEndpoint(options.path)) {
            final token = await getAccessToken();
            if (token != null && token.isNotEmpty) {
              options.headers['Authorization'] = 'Bearer $token';
            }
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          final statusCode = err.response?.statusCode;
          final path = err.requestOptions.path;

          if (_isAuthPublicEndpoint(path)) {
            return handler.next(err);
          }

          // Detect explicit account deactivation (401/403 with inactive code)
          final data = err.response?.data;
          final code = data is Map ? data['code']?.toString() : null;
          final detail = data is Map ? data['detail']?.toString().toLowerCase() : null;
          final isDeactivated = code == 'staff_inactive' ||
              code == 'user_inactive' ||
              (statusCode == 403 &&
                  detail != null &&
                  (detail.contains('inactive') || detail.contains('deactivated')));

          if (isDeactivated) {
            await clearTokens();
            onForcedLogout?.call();
            return handler.next(err);
          }

          // Automatic JWT refresh on 401
          final alreadyRetried = err.requestOptions.extra['_retried'] == true;
          if (statusCode == 401 && !alreadyRetried) {
            final newAccess = await _refreshAccessToken();
            if (newAccess != null && newAccess.isNotEmpty) {
              final retryOptions = err.requestOptions;
              retryOptions.extra['_retried'] = true;
              retryOptions.headers['Authorization'] = 'Bearer $newAccess';
              try {
                final response = await _dio.fetch<dynamic>(retryOptions);
                return handler.resolve(response);
              } on DioException catch (retryErr) {
                return handler.next(retryErr);
              }
            } else {
              await clearTokens();
              onForcedLogout?.call();
            }
          }

          return handler.next(err);
        },
      ),
    );
  }

  Future<String?> _refreshAccessToken() async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }

    final completer = Completer<String?>();
    _refreshCompleter = completer;

    try {
      final refreshToken = await getRefreshToken();
      if (refreshToken == null || refreshToken.isEmpty) {
        completer.complete(null);
        return null;
      }

      final refreshDio = Dio(
        BaseOptions(
          baseUrl: config.baseUrl,
          connectTimeout: const Duration(seconds: 10),
          receiveTimeout: const Duration(seconds: 10),
          headers: const {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
        ),
      );

      final res = await refreshDio.post<Map<String, dynamic>>(
        '/auth/refresh/',
        data: {'refresh': refreshToken},
      );

      final newAccess = res.data?['access']?.toString();
      final newRefresh = res.data?['refresh']?.toString() ?? refreshToken;

      if (newAccess != null && newAccess.isNotEmpty) {
        await saveTokens(access: newAccess, refresh: newRefresh);
        completer.complete(newAccess);
        return newAccess;
      }
      completer.complete(null);
      return null;
    } catch (_) {
      completer.complete(null);
      return null;
    } finally {
      _refreshCompleter = null;
    }
  }

  /// Fetch all pages from a DRF paginated list endpoint (or plain list).
  Future<List<Map<String, dynamic>>> fetchAllPages(
    String path, {
    Map<String, dynamic>? queryParameters,
  }) async {
    final items = <Map<String, dynamic>>[];
    var page = 1;
    while (page <= 20) {
      final params = <String, dynamic>{
        ...?queryParameters,
        'page': page,
      };
      final response = await _dio.get<dynamic>(path, queryParameters: params);
      final data = response.data;
      if (data is List) {
        for (final entry in data) {
          if (entry is Map) {
            items.add(Map<String, dynamic>.from(entry));
          }
        }
        break;
      }
      if (data is Map) {
        final results = data['results'];
        if (results is List) {
          for (final entry in results) {
            if (entry is Map) {
              items.add(Map<String, dynamic>.from(entry));
            }
          }
        }
        if (data['next'] == null) break;
        page += 1;
      } else {
        break;
      }
    }
    return items;
  }

  static bool isNetworkError(Object error) {
    if (error is DioException) {
      if (error.type == DioExceptionType.connectionTimeout ||
          error.type == DioExceptionType.sendTimeout ||
          error.type == DioExceptionType.receiveTimeout ||
          error.type == DioExceptionType.connectionError) {
        return true;
      }
      if (error.type == DioExceptionType.unknown &&
          (error.error is SocketException || error.response == null)) {
        return true;
      }
    }
    return error is SocketException;
  }

  static String extractError(
    Object error, {
    String fallback = 'Something went wrong. Please try again.',
  }) {
    if (error is DioException) {
      if (isNetworkError(error)) {
        return 'Cannot reach the CottonKing server. Check your internet or Server URL settings.';
      }
      final data = error.response?.data;
      if (data is Map) {
        if (data['detail'] != null) {
          return data['detail'].toString();
        }
        for (final entry in data.entries) {
          final v = entry.value;
          if (v is List && v.isNotEmpty) {
            return '${entry.key}: ${v.first}';
          }
          if (v is String && v.isNotEmpty) {
            return v;
          }
        }
      } else if (data is String && data.isNotEmpty && data.length < 200) {
        return data;
      }
    }
    return fallback;
  }
}
