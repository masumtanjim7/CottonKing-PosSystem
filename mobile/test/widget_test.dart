import 'package:cottonking_mobile/core/models/chalan_models.dart';
import 'package:cottonking_mobile/core/models/order_models.dart';
import 'package:cottonking_mobile/core/network/api_config.dart';
import 'package:cottonking_mobile/core/theme/app_theme.dart';
import 'package:cottonking_mobile/features/auth/splash_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('ApiConfig normalizes base URLs cleanly', () {
    expect(
      ApiConfig.normalizeBaseUrl('192.168.0.105:8000'),
      'http://192.168.0.105:8000/api/v1',
    );
    expect(
      ApiConfig.normalizeBaseUrl('https://api.cottonking.com/api/v1/'),
      'https://api.cottonking.com/api/v1',
    );
    expect(
      ApiConfig.normalizeBaseUrl(''),
      ApiConfig.defaultBaseUrl,
    );

    final cfg = ApiConfig();
    expect(
      cfg.autoConnectCandidates,
      [ApiConfig.emulatorBaseUrl, ApiConfig.usbBaseUrl],
    );
  });

  test('OfflineFieldOrderDraft serializes and restores accurately', () {
    const draft = OfflineFieldOrderDraft(
      localId: 'OFF-123',
      customerId: 'cust-1',
      customerName: 'Shwapno',
      outletId: 'out-1',
      outletName: 'Shwapno Mirpur 10',
      outletAddress: 'Mirpur 10, Dhaka',
      poNumber: 'PO-9901',
      notes: 'Morning drop',
      items: [
        FieldOrderItemDraft(
          variantId: 'var-1',
          productName: 'Cotton Ankle Socks',
          sku: 'CK-SCK-BLK',
          variantLabel: 'Free Size • Black',
          scannedBarcode: '3310001',
          quantity: 12,
          tradePrice: 110.0,
          mrp: 140.0,
          warehouseStock: 50,
        ),
      ],
      createdAtIso: '2026-12-31T12:00:00.000Z',
    );

    final restored = OfflineFieldOrderDraft.fromJson(draft.toJson());
    expect(restored.localId, 'OFF-123');
    expect(restored.customerName, 'Shwapno');
    expect(restored.totalUnits, 12);
    expect(restored.totalEstimatedAmount, 1320.0);
    expect(restored.items.first.scannedBarcode, '3310001');
  });

  test('ChalanSale parses 360 degree audit, GRN, and items cleanly', () {
    final sale = ChalanSale.fromJson({
      'id': 'sale-1',
      'invoice_number': 'CK-20261231-0001',
      'chalan_number': 'CH-20261231-0001',
      'customer_name': 'Shwapno',
      'outlet_name': 'Shwapno Uttara',
      'field_order_number': 'ORD-20261231-0001',
      'po_number': 'PO-7788',
      'order_taker_name': 'Rahim',
      'packer_name': 'Karim',
      'delivery_staff_name': 'Jamal',
      'total_amount': '4200.00',
      'grn_number': 'GRN-101',
      'grn_received_amount': '3800.00',
      'grn_discrepancy_amount': '400.00',
      'grn_status': 'DISCREPANCY',
      'delivery_status': 'DISPATCHED',
      'top_sheet_number': 'TS-20261231-0001',
      'items': [
        {
          'id': 'item-1',
          'variant': 'var-1',
          'sku': 'CK-SCK-BLK',
          'product_name': 'Cotton Ankle Socks',
          'quantity': 10,
          'unit_price': '400.00',
          'line_total': '4000.00',
        },
      ],
    });

    expect(sale.displayRef, 'CH-20261231-0001');
    expect(sale.grnDiscrepancyAmount, 400.0);
    expect(sale.packerName, 'Karim');
    expect(sale.totalUnits, 10);
  });

  testWidgets('SplashScreen displays CottonKing brand title', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme,
        home: const SplashScreen(),
      ),
    );
    expect(find.text('CottonKing'), findsOneWidget);
  });
}
