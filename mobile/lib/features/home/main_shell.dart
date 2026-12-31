import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/providers/order_provider.dart';
import '../../core/theme/app_theme.dart';
import '../orders/my_orders_screen.dart';
import '../orders/new_order_screen.dart';
import 'chalan_scan_stub_screen.dart';
import 'stock_more_screen.dart';

class MainShell extends StatefulWidget {
  const MainShell({super.key});

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  int _index = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        context.read<OrderProvider>().bootstrap();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final pendingOffline = context.select<OrderProvider, int>(
      (p) => p.pendingOfflineCount,
    );

    const pages = <Widget>[
      NewOrderScreen(),
      MyOrdersScreen(),
      ChalanScanStubScreen(),
      StockMoreScreen(),
    ];

    return Scaffold(
      backgroundColor: AppColors.background,
      body: IndexedStack(index: _index, children: pages),
      bottomNavigationBar: Container(
        decoration: const BoxDecoration(
          color: AppColors.card,
          border: Border(top: BorderSide(color: AppColors.border)),
        ),
        child: NavigationBar(
          height: 68,
          backgroundColor: AppColors.card,
          surfaceTintColor: Colors.transparent,
          indicatorColor: AppColors.emerald.withValues(alpha: 0.18),
          selectedIndex: _index,
          labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
          onDestinationSelected: (value) => setState(() => _index = value),
          destinations: [
            const NavigationDestination(
              icon: Icon(
                Icons.add_box_outlined,
                color: AppColors.textSecondary,
              ),
              selectedIcon: Icon(
                Icons.add_box_rounded,
                color: AppColors.emerald,
              ),
              label: 'New Order',
            ),
            NavigationDestination(
              icon: Badge(
                isLabelVisible: pendingOffline > 0,
                backgroundColor: AppColors.amber,
                textColor: const Color(0xFF1F1300),
                label: Text('$pendingOffline'),
                child: const Icon(
                  Icons.receipt_long_outlined,
                  color: AppColors.textSecondary,
                ),
              ),
              selectedIcon: Badge(
                isLabelVisible: pendingOffline > 0,
                backgroundColor: AppColors.amber,
                textColor: const Color(0xFF1F1300),
                label: Text('$pendingOffline'),
                child: const Icon(
                  Icons.receipt_long_rounded,
                  color: AppColors.emerald,
                ),
              ),
              label: 'My Orders',
            ),
            const NavigationDestination(
              icon: Icon(
                Icons.document_scanner_outlined,
                color: AppColors.textSecondary,
              ),
              selectedIcon: Icon(
                Icons.document_scanner_rounded,
                color: AppColors.emerald,
              ),
              label: 'Chalan Scan',
            ),
            const NavigationDestination(
              icon: Icon(
                Icons.inventory_2_outlined,
                color: AppColors.textSecondary,
              ),
              selectedIcon: Icon(
                Icons.inventory_2_rounded,
                color: AppColors.emerald,
              ),
              label: 'Stock & More',
            ),
          ],
        ),
      ),
    );
  }
}
