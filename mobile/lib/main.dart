import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import 'core/network/api_client.dart';
import 'core/network/api_config.dart';
import 'core/providers/auth_provider.dart';
import 'core/providers/notification_provider.dart';
import 'core/providers/order_provider.dart';
import 'core/theme/app_theme.dart';
import 'features/auth/force_change_password_screen.dart';
import 'features/auth/login_screen.dart';
import 'features/auth/splash_screen.dart';
import 'features/home/main_shell.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
      systemNavigationBarColor: AppColors.card,
      systemNavigationBarIconBrightness: Brightness.light,
    ),
  );

  final apiConfig = ApiConfig();
  await apiConfig.load();
  final apiClient = ApiClient(config: apiConfig);

  runApp(CottonKingApp(apiConfig: apiConfig, apiClient: apiClient));
}

class CottonKingApp extends StatelessWidget {
  const CottonKingApp({
    super.key,
    required this.apiConfig,
    required this.apiClient,
  });

  final ApiConfig apiConfig;
  final ApiClient apiClient;

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider<AuthProvider>(
          create: (_) => AuthProvider(
            apiConfig: apiConfig,
            apiClient: apiClient,
          )..initialize(),
        ),
        ChangeNotifierProvider<OrderProvider>(
          create: (_) => OrderProvider(apiClient: apiClient),
        ),
        ChangeNotifierProvider<NotificationProvider>(
          create: (_) => NotificationProvider(apiClient: apiClient),
        ),
      ],
      child: MaterialApp(
        title: 'CottonKing',
        debugShowCheckedModeBanner: false,
        theme: AppTheme.darkTheme,
        home: const _AuthGate(),
      ),
    );
  }
}

class _AuthGate extends StatelessWidget {
  const _AuthGate();

  @override
  Widget build(BuildContext context) {
    final status = context.select<AuthProvider, AuthStatus>((a) => a.status);

    switch (status) {
      case AuthStatus.checking:
        return const SplashScreen();
      case AuthStatus.unauthenticated:
        return const LoginScreen();
      case AuthStatus.mustChangePassword:
        return const ForceChangePasswordScreen();
      case AuthStatus.authenticated:
        return const MainShell();
    }
  }
}
