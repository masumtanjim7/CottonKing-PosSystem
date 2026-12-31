import 'package:shared_preferences/shared_preferences.dart';

class ServerProbeResult {
  const ServerProbeResult({
    required this.reachable,
    required this.url,
    required this.message,
    this.latencyMs,
    this.statusCode,
  });

  final bool reachable;
  final String url;
  final String message;
  final int? latencyMs;
  final int? statusCode;
}

class ApiConfig {
  static const String _prefKeyBaseUrl = 'cottonking_api_base_url';
  static const String usbBaseUrl = 'http://127.0.0.1:8000/api/v1';
  static const String emulatorBaseUrl = 'http://10.0.2.2:8000/api/v1';
  static const String defaultBaseUrl = emulatorBaseUrl;

  String _baseUrl = defaultBaseUrl;

  String get baseUrl => _baseUrl;

  /// Ordered, deduplicated server candidates for Smart Auto-Connect:
  /// 1) Currently saved URL, 2) USB ADB Reverse (127.0.0.1), 3) Android Emulator (10.0.2.2).
  List<String> get autoConnectCandidates {
    final seen = <String>{};
    final ordered = <String>[];
    for (final candidate in [_baseUrl, usbBaseUrl, emulatorBaseUrl]) {
      final norm = normalizeBaseUrl(candidate);
      if (seen.add(norm)) {
        ordered.add(norm);
      }
    }
    return ordered;
  }

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_prefKeyBaseUrl);
    if (saved != null && saved.trim().isNotEmpty) {
      _baseUrl = normalizeBaseUrl(saved);
    }
  }

  Future<void> setBaseUrl(String rawUrl) async {
    final normalized = normalizeBaseUrl(rawUrl);
    _baseUrl = normalized;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefKeyBaseUrl, normalized);
  }

  Future<void> resetToDefault() async {
    await setBaseUrl(defaultBaseUrl);
  }

  static String normalizeBaseUrl(String raw) {
    var value = raw.trim();
    if (value.isEmpty) return defaultBaseUrl;
    if (!value.startsWith('http://') && !value.startsWith('https://')) {
      value = 'http://$value';
    }
    while (value.endsWith('/')) {
      value = value.substring(0, value.length - 1);
    }
    if (!value.endsWith('/api/v1')) {
      value = '$value/api/v1';
    }
    return value;
  }
}
