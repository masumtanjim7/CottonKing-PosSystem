double _parseDouble(dynamic val) {
  if (val == null) return 0.0;
  if (val is num) return val.toDouble();
  return double.tryParse(val.toString()) ?? 0.0;
}

int _parseInt(dynamic val) {
  if (val == null) return 0;
  if (val is num) return val.toInt();
  return int.tryParse(val.toString()) ?? 0;
}

class CustomerOutlet {
  const CustomerOutlet({
    required this.id,
    required this.customerId,
    required this.name,
    required this.outletCode,
    required this.contactPerson,
    required this.phone,
    required this.address,
    required this.isActive,
  });

  final String id;
  final String customerId;
  final String name;
  final String outletCode;
  final String contactPerson;
  final String phone;
  final String address;
  final bool isActive;

  factory CustomerOutlet.fromJson(Map<String, dynamic> json) {
    return CustomerOutlet(
      id: json['id']?.toString() ?? '',
      customerId: json['customer']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      outletCode: json['outlet_code']?.toString() ?? '',
      contactPerson: json['contact_person']?.toString() ?? '',
      phone: json['phone']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      isActive: json['is_active'] as bool? ?? true,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'customer': customerId,
        'name': name,
        'outlet_code': outletCode,
        'contact_person': contactPerson,
        'phone': phone,
        'address': address,
        'is_active': isActive,
      };
}

class Customer {
  const Customer({
    required this.id,
    required this.name,
    required this.phone,
    required this.barcodePrefix,
    required this.groupName,
    required this.creditBalance,
    required this.isActive,
    required this.outlets,
  });

  final String id;
  final String name;
  final String phone;
  final String barcodePrefix;
  final String groupName;
  final double creditBalance;
  final bool isActive;
  final List<CustomerOutlet> outlets;

  factory Customer.fromJson(Map<String, dynamic> json) {
    final outletsRaw = json['outlets'];
    final outletList = <CustomerOutlet>[];
    if (outletsRaw is List) {
      for (final o in outletsRaw) {
        if (o is Map) {
          outletList.add(
            CustomerOutlet.fromJson(Map<String, dynamic>.from(o)),
          );
        }
      }
    }
    return Customer(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      phone: json['phone']?.toString() ?? '',
      barcodePrefix: json['barcode_prefix']?.toString() ?? '',
      groupName: json['group_name']?.toString() ?? '',
      creditBalance: _parseDouble(json['credit_balance']),
      isActive: json['is_active'] as bool? ?? true,
      outlets: outletList,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'phone': phone,
        'barcode_prefix': barcodePrefix,
        'group_name': groupName,
        'credit_balance': creditBalance,
        'is_active': isActive,
        'outlets': outlets.map((o) => o.toJson()).toList(),
      };
}

class VariantBarcodeEntry {
  const VariantBarcodeEntry({
    required this.barcode,
    this.customerName,
    this.clientItemName = '',
  });

  final String barcode;
  final String? customerName;
  final String clientItemName;

  factory VariantBarcodeEntry.fromJson(Map<String, dynamic> json) {
    return VariantBarcodeEntry(
      barcode: json['barcode']?.toString() ?? '',
      customerName: json['customer_name']?.toString(),
      clientItemName: json['client_item_name']?.toString() ?? '',
    );
  }

  Map<String, dynamic> toJson() => {
        'barcode': barcode,
        'customer_name': customerName,
        'client_item_name': clientItemName,
      };
}

class ProductVariantLookup {
  const ProductVariantLookup({
    required this.id,
    required this.productName,
    required this.sku,
    required this.barcode,
    required this.baseBarcode,
    required this.size,
    required this.color,
    required this.packSize,
    required this.tradePrice,
    required this.mrp,
    required this.warehouseStock,
    required this.matchedBarcode,
    required this.matchedVia,
    this.matchedCustomerName,
    this.matchedClientItemName = '',
    this.clientBarcodes = const [],
  });

  final String id;
  final String productName;
  final String sku;
  final String barcode;
  final String baseBarcode;
  final String size;
  final String color;
  final String packSize;
  final double tradePrice;
  final double mrp;
  final int warehouseStock;
  final String matchedBarcode;
  final String matchedVia;
  final String? matchedCustomerName;
  final String matchedClientItemName;
  final List<VariantBarcodeEntry> clientBarcodes;

  String get variantLabel {
    final parts = [size, color, packSize]
        .where((e) => e.trim().isNotEmpty)
        .toList();
    return parts.join(' • ');
  }

  factory ProductVariantLookup.fromJson(Map<String, dynamic> json) {
    final barcodesRaw = json['barcodes'];
    final barcodeList = <VariantBarcodeEntry>[];
    if (barcodesRaw is List) {
      for (final b in barcodesRaw) {
        if (b is Map) {
          barcodeList.add(
            VariantBarcodeEntry.fromJson(Map<String, dynamic>.from(b)),
          );
        }
      }
    }

    final matchedCust = json['matched_customer'];
    final matchedCustName = matchedCust is Map
        ? matchedCust['name']?.toString()
        : json['matched_customer_name']?.toString();

    final tp = _parseDouble(json['trade_price']);
    final wp = _parseDouble(json['wholesale_price']);
    final mrpVal = _parseDouble(json['mrp']);
    final rpVal = _parseDouble(json['retail_price']);

    return ProductVariantLookup(
      id: json['id']?.toString() ?? '',
      productName: json['product_name']?.toString() ?? '',
      sku: json['sku']?.toString() ?? '',
      barcode: json['barcode']?.toString() ?? '',
      baseBarcode: json['base_barcode']?.toString() ?? '',
      size: json['size']?.toString() ?? '',
      color: json['color']?.toString() ?? '',
      packSize: json['pack_size']?.toString() ?? '',
      tradePrice: tp > 0 ? tp : wp,
      mrp: mrpVal > 0 ? mrpVal : rpVal,
      warehouseStock: _parseInt(json['warehouse_stock']),
      matchedBarcode: json['matched_barcode']?.toString() ??
          json['barcode']?.toString() ??
          '',
      matchedVia: json['matched_via']?.toString() ?? 'MOTHER_BARCODE',
      matchedCustomerName: matchedCustName,
      matchedClientItemName: json['matched_client_item_name']?.toString() ?? '',
      clientBarcodes: barcodeList,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'product_name': productName,
        'sku': sku,
        'barcode': barcode,
        'base_barcode': baseBarcode,
        'size': size,
        'color': color,
        'pack_size': packSize,
        'trade_price': tradePrice,
        'mrp': mrp,
        'warehouse_stock': warehouseStock,
        'matched_barcode': matchedBarcode,
        'matched_via': matchedVia,
        'matched_customer_name': matchedCustomerName,
        'matched_client_item_name': matchedClientItemName,
        'barcodes': clientBarcodes.map((b) => b.toJson()).toList(),
      };

  ProductVariantLookup copyWith({
    int? warehouseStock,
    String? matchedBarcode,
    String? matchedVia,
    String? matchedCustomerName,
    String? matchedClientItemName,
  }) {
    return ProductVariantLookup(
      id: id,
      productName: productName,
      sku: sku,
      barcode: barcode,
      baseBarcode: baseBarcode,
      size: size,
      color: color,
      packSize: packSize,
      tradePrice: tradePrice,
      mrp: mrp,
      warehouseStock: warehouseStock ?? this.warehouseStock,
      matchedBarcode: matchedBarcode ?? this.matchedBarcode,
      matchedVia: matchedVia ?? this.matchedVia,
      matchedCustomerName: matchedCustomerName ?? this.matchedCustomerName,
      matchedClientItemName:
          matchedClientItemName ?? this.matchedClientItemName,
      clientBarcodes: clientBarcodes,
    );
  }
}

class FieldOrderItemDraft {
  const FieldOrderItemDraft({
    required this.variantId,
    required this.productName,
    required this.sku,
    required this.variantLabel,
    required this.scannedBarcode,
    required this.quantity,
    required this.tradePrice,
    required this.mrp,
    required this.warehouseStock,
  });

  final String variantId;
  final String productName;
  final String sku;
  final String variantLabel;
  final String scannedBarcode;
  final int quantity;
  final double tradePrice;
  final double mrp;
  final int warehouseStock;

  double get lineTotal => quantity * tradePrice;

  FieldOrderItemDraft copyWith({int? quantity}) {
    return FieldOrderItemDraft(
      variantId: variantId,
      productName: productName,
      sku: sku,
      variantLabel: variantLabel,
      scannedBarcode: scannedBarcode,
      quantity: quantity ?? this.quantity,
      tradePrice: tradePrice,
      mrp: mrp,
      warehouseStock: warehouseStock,
    );
  }

  Map<String, dynamic> toApiPayload() => {
        'variant': variantId,
        'scanned_barcode': scannedBarcode,
        'quantity': quantity,
        'trade_price': tradePrice.toStringAsFixed(2),
        'mrp': mrp.toStringAsFixed(2),
      };

  Map<String, dynamic> toJson() => {
        'variant_id': variantId,
        'product_name': productName,
        'sku': sku,
        'variant_label': variantLabel,
        'scanned_barcode': scannedBarcode,
        'quantity': quantity,
        'trade_price': tradePrice,
        'mrp': mrp,
        'warehouse_stock': warehouseStock,
      };

  factory FieldOrderItemDraft.fromJson(Map<String, dynamic> json) {
    return FieldOrderItemDraft(
      variantId: json['variant_id']?.toString() ?? '',
      productName: json['product_name']?.toString() ?? '',
      sku: json['sku']?.toString() ?? '',
      variantLabel: json['variant_label']?.toString() ?? '',
      scannedBarcode: json['scanned_barcode']?.toString() ?? '',
      quantity: _parseInt(json['quantity']),
      tradePrice: _parseDouble(json['trade_price']),
      mrp: _parseDouble(json['mrp']),
      warehouseStock: _parseInt(json['warehouse_stock']),
    );
  }
}

class OfflineFieldOrderDraft {
  const OfflineFieldOrderDraft({
    required this.localId,
    required this.customerId,
    required this.customerName,
    this.outletId,
    this.outletName,
    this.outletAddress,
    this.orderTakerId,
    this.orderTakerName,
    required this.poNumber,
    required this.notes,
    required this.items,
    required this.createdAtIso,
  });

  final String localId;
  final String customerId;
  final String customerName;
  final String? outletId;
  final String? outletName;
  final String? outletAddress;
  final String? orderTakerId;
  final String? orderTakerName;
  final String poNumber;
  final String notes;
  final List<FieldOrderItemDraft> items;
  final String createdAtIso;

  double get totalEstimatedAmount =>
      items.fold(0.0, (sum, item) => sum + item.lineTotal);

  int get totalUnits => items.fold(0, (sum, item) => sum + item.quantity);

  Map<String, dynamic> toApiPayload() => {
        'customer': customerId,
        if (outletId != null && outletId!.isNotEmpty) 'outlet': outletId,
        if (orderTakerId != null && orderTakerId!.isNotEmpty)
          'order_taker': orderTakerId,
        'po_number': poNumber,
        'notes': notes,
        'items': items.map((e) => e.toApiPayload()).toList(),
      };

  Map<String, dynamic> toJson() => {
        'local_id': localId,
        'customer_id': customerId,
        'customer_name': customerName,
        'outlet_id': outletId,
        'outlet_name': outletName,
        'outlet_address': outletAddress,
        'order_taker_id': orderTakerId,
        'order_taker_name': orderTakerName,
        'po_number': poNumber,
        'notes': notes,
        'items': items.map((e) => e.toJson()).toList(),
        'created_at_iso': createdAtIso,
      };

  factory OfflineFieldOrderDraft.fromJson(Map<String, dynamic> json) {
    final itemsRaw = json['items'];
    final list = <FieldOrderItemDraft>[];
    if (itemsRaw is List) {
      for (final i in itemsRaw) {
        if (i is Map) {
          list.add(
            FieldOrderItemDraft.fromJson(Map<String, dynamic>.from(i)),
          );
        }
      }
    }
    return OfflineFieldOrderDraft(
      localId: json['local_id']?.toString() ?? '',
      customerId: json['customer_id']?.toString() ?? '',
      customerName: json['customer_name']?.toString() ?? '',
      outletId: json['outlet_id']?.toString(),
      outletName: json['outlet_name']?.toString(),
      outletAddress: json['outlet_address']?.toString(),
      orderTakerId: json['order_taker_id']?.toString(),
      orderTakerName: json['order_taker_name']?.toString(),
      poNumber: json['po_number']?.toString() ?? '',
      notes: json['notes']?.toString() ?? '',
      items: list,
      createdAtIso: json['created_at_iso']?.toString() ?? '',
    );
  }
}

class FieldOrderItem {
  const FieldOrderItem({
    required this.id,
    required this.variantId,
    required this.sku,
    required this.productName,
    required this.size,
    required this.color,
    required this.packSize,
    required this.scannedBarcode,
    required this.quantity,
    required this.tradePrice,
    required this.mrp,
    required this.lineTotal,
  });

  final String id;
  final String variantId;
  final String sku;
  final String productName;
  final String size;
  final String color;
  final String packSize;
  final String scannedBarcode;
  final int quantity;
  final double tradePrice;
  final double mrp;
  final double lineTotal;

  String get variantLabel =>
      [size, color, packSize].where((e) => e.trim().isNotEmpty).join(' • ');

  factory FieldOrderItem.fromJson(Map<String, dynamic> json) {
    return FieldOrderItem(
      id: json['id']?.toString() ?? '',
      variantId: json['variant']?.toString() ?? '',
      sku: json['sku']?.toString() ?? '',
      productName: json['product_name']?.toString() ?? '',
      size: json['size']?.toString() ?? '',
      color: json['color']?.toString() ?? '',
      packSize: json['pack_size']?.toString() ?? '',
      scannedBarcode: json['scanned_barcode']?.toString() ?? '',
      quantity: _parseInt(json['quantity']),
      tradePrice: _parseDouble(json['trade_price']),
      mrp: _parseDouble(json['mrp']),
      lineTotal: _parseDouble(json['line_total']),
    );
  }
}

class FieldOrder {
  const FieldOrder({
    required this.id,
    required this.orderNumber,
    required this.customerId,
    required this.customerName,
    required this.customerPhone,
    this.outletId,
    this.outletName,
    this.outletAddress,
    this.orderTakerName,
    required this.poNumber,
    required this.status,
    required this.notes,
    required this.totalEstimatedAmount,
    required this.chalanNumbers,
    required this.items,
    required this.createdAt,
  });

  final String id;
  final String orderNumber;
  final String customerId;
  final String customerName;
  final String customerPhone;
  final String? outletId;
  final String? outletName;
  final String? outletAddress;
  final String? orderTakerName;
  final String poNumber;
  final String status;
  final String notes;
  final double totalEstimatedAmount;
  final List<String> chalanNumbers;
  final List<FieldOrderItem> items;
  final DateTime createdAt;

  int get totalUnits => items.fold(0, (sum, item) => sum + item.quantity);

  factory FieldOrder.fromJson(Map<String, dynamic> json) {
    final itemsRaw = json['items'];
    final parsedItems = <FieldOrderItem>[];
    if (itemsRaw is List) {
      for (final i in itemsRaw) {
        if (i is Map) {
          parsedItems.add(
            FieldOrderItem.fromJson(Map<String, dynamic>.from(i)),
          );
        }
      }
    }

    final chalansRaw = json['chalan_numbers'];
    final chalans = <String>[];
    if (chalansRaw is List) {
      for (final c in chalansRaw) {
        if (c != null && c.toString().isNotEmpty) {
          chalans.add(c.toString());
        }
      }
    }

    return FieldOrder(
      id: json['id']?.toString() ?? '',
      orderNumber: json['order_number']?.toString() ?? '',
      customerId: json['customer']?.toString() ?? '',
      customerName: json['customer_name']?.toString() ?? '',
      customerPhone: json['customer_phone']?.toString() ?? '',
      outletId: json['outlet']?.toString(),
      outletName: json['outlet_name']?.toString(),
      outletAddress: json['outlet_address']?.toString(),
      orderTakerName: json['order_taker_name']?.toString(),
      poNumber: json['po_number']?.toString() ?? '',
      status: json['status']?.toString() ?? 'PENDING',
      notes: json['notes']?.toString() ?? '',
      totalEstimatedAmount: _parseDouble(json['total_estimated_amount']),
      chalanNumbers: chalans,
      items: parsedItems,
      createdAt:
          DateTime.tryParse(json['created_at']?.toString() ?? '') ??
          DateTime.now(),
    );
  }
}
