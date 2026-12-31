import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../../core/models/order_models.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/providers/order_provider.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/notification_bell_button.dart';
import 'barcode_scanner_screen.dart';
import 'order_share_sheet.dart';

final _bdt = NumberFormat('#,##0.##', 'en_IN');

class NewOrderScreen extends StatefulWidget {
  const NewOrderScreen({super.key});

  @override
  State<NewOrderScreen> createState() => _NewOrderScreenState();
}

class _NewOrderScreenState extends State<NewOrderScreen> {
  final _poCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();

  Customer? _selectedCustomer;
  CustomerOutlet? _selectedOutlet;
  final List<FieldOrderItemDraft> _cart = [];

  bool _submitting = false;
  bool _lookingUpBarcode = false;

  @override
  void dispose() {
    _poCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  double get _cartTotal =>
      _cart.fold(0.0, (sum, item) => sum + item.lineTotal);

  int get _cartUnits => _cart.fold(0, (sum, item) => sum + item.quantity);

  Future<void> _openScanner() async {
    final code = await Navigator.of(context).push<String>(
      MaterialPageRoute<String>(
        builder: (_) => const BarcodeScannerScreen(),
      ),
    );
    if (code == null || code.trim().isEmpty || !mounted) return;
    await _resolveAndPromptQuantity(code.trim());
  }

  Future<void> _resolveAndPromptQuantity(String barcode) async {
    setState(() => _lookingUpBarcode = true);
    final orders = context.read<OrderProvider>();
    final variant = await orders.lookupBarcode(barcode);
    if (!mounted) return;
    setState(() => _lookingUpBarcode = false);

    if (variant == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('No product found for barcode "$barcode".'),
          backgroundColor: AppColors.cardElevated,
        ),
      );
      return;
    }

    await _showAddVariantQuantitySheet(variant, scannedBarcode: barcode);
  }

  Future<void> _openCatalogSearchSheet() async {
    final orders = context.read<OrderProvider>();
    final searchCtrl = TextEditingController();

    final picked = await showModalBottomSheet<ProductVariantLookup>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.card,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            final results = orders.searchCachedVariants(searchCtrl.text);
            return DraggableScrollableSheet(
              initialChildSize: 0.78,
              minChildSize: 0.5,
              maxChildSize: 0.92,
              expand: false,
              builder: (_, scrollCtrl) {
                return Padding(
                  padding: EdgeInsets.only(
                    left: 16,
                    right: 16,
                    top: 14,
                    bottom: MediaQuery.of(ctx).viewInsets.bottom + 12,
                  ),
                  child: Column(
                    children: [
                      Container(
                        width: 40,
                        height: 4,
                        margin: const EdgeInsets.only(bottom: 14),
                        decoration: BoxDecoration(
                          color: AppColors.border,
                          borderRadius: BorderRadius.circular(4),
                        ),
                      ),
                      TextField(
                        controller: searchCtrl,
                        autofocus: true,
                        onChanged: (_) => setSheetState(() {}),
                        decoration: const InputDecoration(
                          hintText:
                              'Search product name, SKU, size, or barcode...',
                          prefixIcon: Icon(
                            Icons.search_rounded,
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Expanded(
                        child: results.isEmpty
                            ? const Center(
                                child: Text(
                                  'No matching variants in catalog.',
                                  style: TextStyle(
                                    color: AppColors.textSecondary,
                                    fontSize: 13,
                                  ),
                                ),
                              )
                            : ListView.separated(
                                controller: scrollCtrl,
                                itemCount: results.length,
                                separatorBuilder: (_, _) =>
                                    const SizedBox(height: 8),
                                itemBuilder: (_, i) {
                                  final v = results[i];
                                  return InkWell(
                                    onTap: () => Navigator.of(ctx).pop(v),
                                    borderRadius: BorderRadius.circular(14),
                                    child: Container(
                                      padding: const EdgeInsets.all(12),
                                      decoration: BoxDecoration(
                                        color: AppColors.background,
                                        borderRadius: BorderRadius.circular(14),
                                        border: Border.all(
                                          color: AppColors.border,
                                        ),
                                      ),
                                      child: Row(
                                        children: [
                                          Expanded(
                                            child: Column(
                                              crossAxisAlignment:
                                                  CrossAxisAlignment.start,
                                              children: [
                                                Text(
                                                  v.productName,
                                                  style: const TextStyle(
                                                    fontSize: 14,
                                                    fontWeight: FontWeight.w700,
                                                    color:
                                                        AppColors.textPrimary,
                                                  ),
                                                ),
                                                if (v.variantLabel.isNotEmpty)
                                                  Text(
                                                    v.variantLabel,
                                                    style: const TextStyle(
                                                      fontSize: 12,
                                                      color: AppColors
                                                          .textSecondary,
                                                    ),
                                                  ),
                                                const SizedBox(height: 4),
                                                Text(
                                                  v.sku,
                                                  style: AppTheme.mono(
                                                    fontSize: 11,
                                                    color:
                                                        AppColors.emeraldLight,
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                          Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.end,
                                            children: [
                                              Text(
                                                'TP ৳${_bdt.format(v.tradePrice)}',
                                                style: AppTheme.mono(
                                                  fontSize: 12.5,
                                                  color: AppColors.emerald,
                                                ),
                                              ),
                                              Text(
                                                'MRP ৳${_bdt.format(v.mrp)}',
                                                style: AppTheme.mono(
                                                  fontSize: 11,
                                                  color:
                                                      AppColors.textSecondary,
                                                ),
                                              ),
                                              const SizedBox(height: 4),
                                              _StockPill(
                                                stock: v.warehouseStock,
                                              ),
                                            ],
                                          ),
                                        ],
                                      ),
                                    ),
                                  );
                                },
                              ),
                      ),
                    ],
                  ),
                );
              },
            );
          },
        );
      },
    );

    searchCtrl.dispose();
    if (picked != null && mounted) {
      await _showAddVariantQuantitySheet(
        picked,
        scannedBarcode: picked.barcode.isNotEmpty ? picked.barcode : picked.sku,
      );
    }
  }

  Future<void> _showAddVariantQuantitySheet(
    ProductVariantLookup variant, {
    required String scannedBarcode,
  }) async {
    final qtyCtrl = TextEditingController(text: '12');

    final qty = await showModalBottomSheet<int>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.card,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            final parsedQty = int.tryParse(qtyCtrl.text.trim()) ?? 0;
            final lineTotal = parsedQty * variant.tradePrice;
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 18,
                bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (variant.matchedVia == 'CLIENT_BARCODE') ...[
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 3,
                                ),
                                margin: const EdgeInsets.only(bottom: 6),
                                decoration: BoxDecoration(
                                  color: AppColors.emerald.withValues(
                                    alpha: 0.14,
                                  ),
                                  borderRadius: BorderRadius.circular(8),
                                  border: Border.all(
                                    color: AppColors.emerald.withValues(
                                      alpha: 0.4,
                                    ),
                                  ),
                                ),
                                child: Text(
                                  variant.matchedCustomerName != null
                                      ? 'Client Barcode (${variant.matchedCustomerName}): $scannedBarcode'
                                      : 'Client Barcode: $scannedBarcode',
                                  style: AppTheme.mono(
                                    fontSize: 10.5,
                                    color: AppColors.emeraldLight,
                                  ),
                                ),
                              ),
                            ],
                            Text(
                              variant.productName,
                              style: const TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.w800,
                                color: AppColors.textPrimary,
                              ),
                            ),
                            if (variant.variantLabel.isNotEmpty)
                              Text(
                                variant.variantLabel,
                                style: const TextStyle(
                                  fontSize: 13,
                                  color: AppColors.textSecondary,
                                ),
                              ),
                            const SizedBox(height: 4),
                            Text(
                              'SKU: ${variant.sku}',
                              style: AppTheme.mono(
                                fontSize: 11.5,
                                color: AppColors.emeraldLight,
                              ),
                            ),
                          ],
                        ),
                      ),
                      _StockPill(stock: variant.warehouseStock),
                    ],
                  ),
                  const SizedBox(height: 14),

                  // TP / MRP / Warehouse Stock bar
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 12,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.background,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        _MiniMetric(
                          label: 'Trade Price (TP)',
                          value: '৳${_bdt.format(variant.tradePrice)}',
                          valueColor: AppColors.emeraldLight,
                        ),
                        _MiniMetric(
                          label: 'MRP',
                          value: '৳${_bdt.format(variant.mrp)}',
                          valueColor: AppColors.textPrimary,
                        ),
                        _MiniMetric(
                          label: 'Warehouse Stock',
                          value: '${variant.warehouseStock} pcs',
                          valueColor: variant.warehouseStock <= 0
                              ? AppColors.danger
                              : variant.warehouseStock <= 10
                                  ? AppColors.amber
                                  : AppColors.emerald,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),

                  // Quick Qty Chips
                  Wrap(
                    spacing: 8,
                    children: [6, 12, 24, 36, 48].map((preset) {
                      return ActionChip(
                        label: Text('+$preset'),
                        onPressed: () {
                          qtyCtrl.text = '$preset';
                          setSheetState(() {});
                        },
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 12),

                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: qtyCtrl,
                          autofocus: true,
                          keyboardType: TextInputType.number,
                          style: AppTheme.mono(fontSize: 18),
                          onChanged: (_) => setSheetState(() {}),
                          decoration: const InputDecoration(
                            labelText: 'Order Quantity (pcs)',
                          ),
                        ),
                      ),
                      const SizedBox(width: 14),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          const Text(
                            'Line Total (TP)',
                            style: TextStyle(
                              fontSize: 11,
                              color: AppColors.textSecondary,
                            ),
                          ),
                          Text(
                            '৳${_bdt.format(lineTotal)}',
                            style: AppTheme.mono(
                              fontSize: 17,
                              color: AppColors.emerald,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),
                  ElevatedButton.icon(
                    onPressed: parsedQty > 0
                        ? () => Navigator.of(ctx).pop(parsedQty)
                        : null,
                    icon: const Icon(Icons.add_shopping_cart_rounded, size: 18),
                    label: const Text('Add to Order'),
                  ),
                ],
              ),
            );
          },
        );
      },
    );

    qtyCtrl.dispose();
    if (qty == null || qty <= 0 || !mounted) return;

    setState(() {
      final idx = _cart.indexWhere((e) => e.variantId == variant.id);
      if (idx >= 0) {
        _cart[idx] = _cart[idx].copyWith(quantity: _cart[idx].quantity + qty);
      } else {
        _cart.add(
          FieldOrderItemDraft(
            variantId: variant.id,
            productName: variant.productName,
            sku: variant.sku,
            variantLabel: variant.variantLabel,
            scannedBarcode: scannedBarcode,
            quantity: qty,
            tradePrice: variant.tradePrice,
            mrp: variant.mrp,
            warehouseStock: variant.warehouseStock,
          ),
        );
      }
    });
  }

  Future<void> _postOrder() async {
    if (_selectedCustomer == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select a B2B client first.')),
      );
      return;
    }
    if (_cart.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Scan or add at least one product to post an order.'),
        ),
      );
      return;
    }

    setState(() => _submitting = true);
    final auth = context.read<AuthProvider>();
    final orders = context.read<OrderProvider>();

    final outcome = await orders.submitFieldOrder(
      customer: _selectedCustomer!,
      outlet: _selectedOutlet,
      orderTakerId: auth.staffId,
      orderTakerName: auth.fullName,
      poNumber: _poCtrl.text.trim(),
      notes: _notesCtrl.text.trim(),
      items: _cart,
    );

    if (!mounted) return;
    setState(() => _submitting = false);

    if (outcome.isOnlineSuccess) {
      setState(() {
        _cart.clear();
        _poCtrl.clear();
        _notesCtrl.clear();
      });
      await showOrderShareSheet(
        context,
        order: outcome.postedOrder!,
        isJustPosted: true,
      );
    } else if (outcome.isSavedOffline) {
      setState(() {
        _cart.clear();
        _poCtrl.clear();
        _notesCtrl.clear();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'No internet — Order saved to Offline Queue! Sync from My Orders once online.',
          ),
          duration: Duration(seconds: 4),
        ),
      );
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(outcome.errorMessage ?? 'Could not post order.'),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final orders = context.watch<OrderProvider>();
    final customers = orders.customers;

    // Keep selected customer synced with refreshed list
    final activeCustomer = _selectedCustomer == null
        ? null
        : customers.where((c) => c.id == _selectedCustomer!.id).firstOrNull ??
            _selectedCustomer;
    final outlets = activeCustomer?.outlets.where((o) => o.isActive).toList() ??
        const <CustomerOutlet>[];

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: Image.asset(
                'assets/images/cottonking_logo.png',
                width: 28,
                height: 28,
                fit: BoxFit.contain,
              ),
            ),
            const SizedBox(width: 10),
            const Text('New Field Order'),
          ],
        ),
        actions: [
          if (orders.usingOfflineCatalog)
            Container(
              margin: const EdgeInsets.only(right: 8),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              decoration: BoxDecoration(
                color: AppColors.amber.withValues(alpha: 0.16),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(
                  color: AppColors.amber.withValues(alpha: 0.45),
                ),
              ),
              child: const Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.cloud_off_rounded, size: 13, color: AppColors.amber),
                  SizedBox(width: 4),
                  Text(
                    'Offline Cache',
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.amber,
                    ),
                  ),
                ],
              ),
            ),
          IconButton(
            tooltip: 'Refresh Catalog & Clients',
            onPressed: orders.loadingCustomers
                ? null
                : () async {
                    await Future.wait([
                      orders.refreshCustomers(),
                      orders.refreshVariantCache(),
                    ]);
                  },
            icon: orders.loadingCustomers
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: AppColors.emerald,
                    ),
                  )
                : const Icon(
                    Icons.refresh_rounded,
                    color: AppColors.emeraldLight,
                  ),
          ),
          const NotificationBellButton(),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 100),
              children: [
                // 1. Client & Showroom Card
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: AppColors.card,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'CLIENT & SHOWROOM',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.8,
                          color: AppColors.emeraldLight,
                        ),
                      ),
                      const SizedBox(height: 12),
                      DropdownButtonFormField<String>(
                        key: ValueKey('cust-${activeCustomer?.id ?? "none"}'),
                        initialValue: activeCustomer?.id,
                        isExpanded: true,
                        dropdownColor: AppColors.cardElevated,
                        decoration: const InputDecoration(
                          labelText: 'Select B2B Client *',
                          prefixIcon: Icon(
                            Icons.storefront_rounded,
                            color: AppColors.emerald,
                            size: 20,
                          ),
                        ),
                        items: customers.map((c) {
                          final prefixBadge = c.barcodePrefix.isNotEmpty
                              ? ' [Prefix ${c.barcodePrefix}]'
                              : '';
                          return DropdownMenuItem<String>(
                            value: c.id,
                            child: Text(
                              '${c.name}$prefixBadge',
                              overflow: TextOverflow.ellipsis,
                            ),
                          );
                        }).toList(),
                        onChanged: (val) {
                          final found =
                              customers.where((c) => c.id == val).firstOrNull;
                          setState(() {
                            _selectedCustomer = found;
                            _selectedOutlet =
                                found != null && found.outlets.isNotEmpty
                                    ? found.outlets.first
                                    : null;
                          });
                        },
                      ),
                      if (outlets.isNotEmpty) ...[
                        const SizedBox(height: 12),
                        DropdownButtonFormField<String>(
                          key: ValueKey(
                            'outlet-${activeCustomer?.id}-${_selectedOutlet?.id ?? "none"}',
                          ),
                          initialValue: _selectedOutlet?.id,
                          isExpanded: true,
                          dropdownColor: AppColors.cardElevated,
                          decoration: const InputDecoration(
                            labelText: 'Showroom / Outlet',
                            prefixIcon: Icon(
                              Icons.location_on_outlined,
                              color: AppColors.emeraldLight,
                              size: 20,
                            ),
                          ),
                          items: outlets.map((o) {
                            return DropdownMenuItem<String>(
                              value: o.id,
                              child: Text(
                                o.name,
                                overflow: TextOverflow.ellipsis,
                              ),
                            );
                          }).toList(),
                          onChanged: (val) {
                            setState(() {
                              _selectedOutlet =
                                  outlets.where((o) => o.id == val).firstOrNull;
                            });
                          },
                        ),
                        if (_selectedOutlet != null &&
                            _selectedOutlet!.address.isNotEmpty) ...[
                          const SizedBox(height: 6),
                          Padding(
                            padding: const EdgeInsets.only(left: 4),
                            child: Text(
                              _selectedOutlet!.address,
                              style: const TextStyle(
                                fontSize: 11.5,
                                color: AppColors.textSecondary,
                              ),
                            ),
                          ),
                        ],
                      ],
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _poCtrl,
                              style: AppTheme.mono(fontSize: 13),
                              decoration: const InputDecoration(
                                labelText: 'PO Number (optional)',
                                hintText: 'PO-SHW-1042',
                                isDense: true,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _notesCtrl,
                        maxLines: 2,
                        minLines: 1,
                        decoration: const InputDecoration(
                          labelText: 'Delivery / Order Notes (optional)',
                          hintText: 'Urgent morning drop, carton packing...',
                          isDense: true,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),

                // 2. Hero Scan Barcode + Search Row
                Row(
                  children: [
                    Expanded(
                      flex: 3,
                      child: SizedBox(
                        height: 54,
                        child: ElevatedButton.icon(
                          onPressed: _lookingUpBarcode ? null : _openScanner,
                          icon: _lookingUpBarcode
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Color(0xFF042217),
                                  ),
                                )
                              : const Icon(
                                  Icons.qr_code_scanner_rounded,
                                  size: 22,
                                ),
                          label: Text(
                            _lookingUpBarcode
                                ? 'Looking up...'
                                : 'Scan Barcode',
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      flex: 2,
                      child: SizedBox(
                        height: 54,
                        child: OutlinedButton.icon(
                          onPressed: _openCatalogSearchSheet,
                          icon: const Icon(Icons.search_rounded, size: 19),
                          label: const Text('Browse'),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 18),

                // 3. Order Items Header
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      'ORDER ITEMS (${_cart.length} SKUs)',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.8,
                        color: AppColors.textSecondary,
                      ),
                    ),
                    if (_cart.isNotEmpty)
                      TextButton(
                        onPressed: () => setState(() => _cart.clear()),
                        style: TextButton.styleFrom(
                          foregroundColor: AppColors.danger,
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        child: const Text(
                          'Clear All',
                          style: TextStyle(fontSize: 12),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 8),

                if (_cart.isEmpty)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 20,
                      vertical: 34,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.card,
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: const Column(
                      children: [
                        Icon(
                          Icons.qr_code_2_rounded,
                          size: 40,
                          color: AppColors.textMuted,
                        ),
                        SizedBox(height: 10),
                        Text(
                          'Ready to Scan',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        SizedBox(height: 4),
                        Text(
                          'Tap "Scan Barcode" to scan Shwapno (33...), Meena Bazar (55...), Agora (77...), or CottonKing barcodes.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 12.5,
                            color: AppColors.textSecondary,
                            height: 1.4,
                          ),
                        ),
                      ],
                    ),
                  )
                else
                  ..._cart.asMap().entries.map((entry) {
                    final idx = entry.key;
                    final item = entry.value;
                    return Container(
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
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      item.productName,
                                      style: const TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w700,
                                        color: AppColors.textPrimary,
                                      ),
                                    ),
                                    if (item.variantLabel.isNotEmpty)
                                      Text(
                                        item.variantLabel,
                                        style: const TextStyle(
                                          fontSize: 12,
                                          color: AppColors.textSecondary,
                                        ),
                                      ),
                                    const SizedBox(height: 3),
                                    Text(
                                      '${item.sku}  •  TP ৳${_bdt.format(item.tradePrice)} / MRP ৳${_bdt.format(item.mrp)}',
                                      style: AppTheme.mono(
                                        fontSize: 11,
                                        color: AppColors.emeraldLight,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              IconButton(
                                visualDensity: VisualDensity.compact,
                                onPressed: () =>
                                    setState(() => _cart.removeAt(idx)),
                                icon: const Icon(
                                  Icons.delete_outline_rounded,
                                  size: 18,
                                  color: AppColors.danger,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Row(
                                children: [
                                  _QtyButton(
                                    icon: Icons.remove_rounded,
                                    onTap: () {
                                      setState(() {
                                        if (item.quantity > 1) {
                                          _cart[idx] = item.copyWith(
                                            quantity: item.quantity - 1,
                                          );
                                        } else {
                                          _cart.removeAt(idx);
                                        }
                                      });
                                    },
                                  ),
                                  Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 14,
                                    ),
                                    child: Text(
                                      '${item.quantity} pcs',
                                      style: AppTheme.mono(fontSize: 14),
                                    ),
                                  ),
                                  _QtyButton(
                                    icon: Icons.add_rounded,
                                    onTap: () {
                                      setState(() {
                                        _cart[idx] = item.copyWith(
                                          quantity: item.quantity + 1,
                                        );
                                      });
                                    },
                                  ),
                                ],
                              ),
                              Text(
                                '৳${_bdt.format(item.lineTotal)}',
                                style: AppTheme.mono(
                                  fontSize: 15,
                                  color: AppColors.emerald,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    );
                  }),
              ],
            ),
          ),

          // Sticky Bottom Post Order Bar
          Container(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
            decoration: const BoxDecoration(
              color: AppColors.card,
              border: Border(top: BorderSide(color: AppColors.border)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        '$_cartUnits pcs • ${_cart.length} SKU(s)',
                        style: const TextStyle(
                          fontSize: 11.5,
                          color: AppColors.textSecondary,
                        ),
                      ),
                      Text(
                        '৳${_bdt.format(_cartTotal)}',
                        style: AppTheme.mono(
                          fontSize: 19,
                          color: AppColors.emeraldLight,
                        ),
                      ),
                    ],
                  ),
                ),
                SizedBox(
                  height: 48,
                  child: ElevatedButton.icon(
                    onPressed: _submitting ? null : _postOrder,
                    icon: _submitting
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Color(0xFF042217),
                            ),
                          )
                        : const Icon(Icons.send_rounded, size: 18),
                    label: Text(_submitting ? 'Posting...' : 'Post Order'),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _QtyButton extends StatelessWidget {
  const _QtyButton({required this.icon, required this.onTap});

  final IconData icon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        width: 34,
        height: 34,
        decoration: BoxDecoration(
          color: AppColors.background,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: AppColors.border),
        ),
        child: Icon(icon, size: 18, color: AppColors.textPrimary),
      ),
    );
  }
}

class _MiniMetric extends StatelessWidget {
  const _MiniMetric({
    required this.label,
    required this.value,
    required this.valueColor,
  });

  final String label;
  final String value;
  final Color valueColor;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            fontSize: 10.5,
            color: AppColors.textSecondary,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          style: AppTheme.mono(fontSize: 13.5, color: valueColor),
        ),
      ],
    );
  }
}

class _StockPill extends StatelessWidget {
  const _StockPill({required this.stock});

  final int stock;

  @override
  Widget build(BuildContext context) {
    final color = stock <= 0
        ? AppColors.danger
        : stock <= 10
            ? AppColors.amber
            : AppColors.emerald;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: color.withValues(alpha: 0.45)),
      ),
      child: Text(
        'Stock: $stock',
        style: AppTheme.mono(fontSize: 10.5, color: color),
      ),
    );
  }
}
