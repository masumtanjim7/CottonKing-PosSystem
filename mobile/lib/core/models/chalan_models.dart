double _toDouble(dynamic val) {
  if (val == null) return 0.0;
  if (val is num) return val.toDouble();
  return double.tryParse(val.toString()) ?? 0.0;
}

double? _toNullableDouble(dynamic val) {
  if (val == null) return null;
  if (val is num) return val.toDouble();
  return double.tryParse(val.toString());
}

int _toInt(dynamic val) {
  if (val == null) return 0;
  if (val is num) return val.toInt();
  return int.tryParse(val.toString()) ?? 0;
}

class SaleItemModel {
  const SaleItemModel({
    required this.id,
    required this.variantId,
    required this.sku,
    required this.barcode,
    required this.productName,
    required this.size,
    required this.color,
    required this.packSize,
    required this.quantity,
    required this.unitPrice,
    required this.discountAmount,
    required this.vatAmount,
    required this.lineTotal,
  });

  final String id;
  final String variantId;
  final String sku;
  final String barcode;
  final String productName;
  final String size;
  final String color;
  final String packSize;
  final int quantity;
  final double unitPrice;
  final double discountAmount;
  final double vatAmount;
  final double lineTotal;

  String get variantLabel =>
      [size, color, packSize].where((e) => e.trim().isNotEmpty).join(' • ');

  factory SaleItemModel.fromJson(Map<String, dynamic> json) {
    return SaleItemModel(
      id: json['id']?.toString() ?? '',
      variantId: json['variant']?.toString() ?? '',
      sku: json['sku']?.toString() ?? '',
      barcode: json['barcode']?.toString() ?? '',
      productName: json['product_name']?.toString() ?? '',
      size: json['size']?.toString() ?? '',
      color: json['color']?.toString() ?? '',
      packSize: json['pack_size']?.toString() ?? '',
      quantity: _toInt(json['quantity']),
      unitPrice: _toDouble(json['unit_price']),
      discountAmount: _toDouble(json['discount_amount']),
      vatAmount: _toDouble(json['vat_amount']),
      lineTotal: _toDouble(json['line_total']),
    );
  }
}

class ChalanSale {
  const ChalanSale({
    required this.id,
    required this.invoiceNumber,
    this.chalanNumber,
    this.customerId,
    this.customerName,
    this.customerPhone,
    this.outletId,
    this.outletName,
    this.outletCode,
    this.fieldOrderNumber,
    required this.poNumber,
    this.orderTakerName,
    this.packerName,
    this.deliveryStaffName,
    required this.saleType,
    required this.subtotal,
    required this.discountAmount,
    required this.vatAmount,
    required this.totalAmount,
    required this.paidAmount,
    required this.dueAmount,
    required this.status,
    required this.deliveryStatus,
    required this.deliveryAddress,
    required this.deliveredBy,
    required this.vehicleNo,
    required this.grnNumber,
    this.grnReceivedDate,
    this.grnReceivedAmount,
    required this.grnDiscrepancyAmount,
    required this.grnStatus,
    required this.grnNotes,
    required this.billSubmissionStatus,
    this.billSubmittedDate,
    this.topSheetNumber,
    required this.soldAt,
    required this.notes,
    required this.items,
  });

  final String id;
  final String invoiceNumber;
  final String? chalanNumber;
  final String? customerId;
  final String? customerName;
  final String? customerPhone;
  final String? outletId;
  final String? outletName;
  final String? outletCode;
  final String? fieldOrderNumber;
  final String poNumber;
  final String? orderTakerName;
  final String? packerName;
  final String? deliveryStaffName;
  final String saleType;
  final double subtotal;
  final double discountAmount;
  final double vatAmount;
  final double totalAmount;
  final double paidAmount;
  final double dueAmount;
  final String status;
  final String deliveryStatus;
  final String deliveryAddress;
  final String deliveredBy;
  final String vehicleNo;
  final String grnNumber;
  final String? grnReceivedDate;
  final double? grnReceivedAmount;
  final double grnDiscrepancyAmount;
  final String grnStatus;
  final String grnNotes;
  final String billSubmissionStatus;
  final String? billSubmittedDate;
  final String? topSheetNumber;
  final DateTime soldAt;
  final String notes;
  final List<SaleItemModel> items;

  String get displayRef =>
      (chalanNumber != null && chalanNumber!.isNotEmpty)
          ? chalanNumber!
          : invoiceNumber;

  int get totalUnits => items.fold(0, (sum, i) => sum + i.quantity);

  factory ChalanSale.fromJson(Map<String, dynamic> json) {
    final itemsRaw = json['items'];
    final parsedItems = <SaleItemModel>[];
    if (itemsRaw is List) {
      for (final i in itemsRaw) {
        if (i is Map) {
          parsedItems.add(SaleItemModel.fromJson(Map<String, dynamic>.from(i)));
        }
      }
    }

    return ChalanSale(
      id: json['id']?.toString() ?? '',
      invoiceNumber: json['invoice_number']?.toString() ?? '',
      chalanNumber: json['chalan_number']?.toString(),
      customerId: json['customer']?.toString(),
      customerName: json['customer_name']?.toString(),
      customerPhone: json['customer_phone']?.toString(),
      outletId: json['outlet']?.toString(),
      outletName: json['outlet_name']?.toString(),
      outletCode: json['outlet_code']?.toString(),
      fieldOrderNumber: json['field_order_number']?.toString(),
      poNumber: json['po_number']?.toString() ?? '',
      orderTakerName: json['order_taker_name']?.toString(),
      packerName: json['packer_name']?.toString(),
      deliveryStaffName: json['delivery_staff_name']?.toString(),
      saleType: json['sale_type']?.toString() ?? 'WHOLESALE',
      subtotal: _toDouble(json['subtotal']),
      discountAmount: _toDouble(json['discount_amount']),
      vatAmount: _toDouble(json['vat_amount']),
      totalAmount: _toDouble(json['total_amount']),
      paidAmount: _toDouble(json['paid_amount']),
      dueAmount: _toDouble(json['due_amount']),
      status: json['status']?.toString() ?? 'COMPLETED',
      deliveryStatus: json['delivery_status']?.toString() ?? 'PENDING',
      deliveryAddress: json['delivery_address']?.toString() ?? '',
      deliveredBy: json['delivered_by']?.toString() ?? '',
      vehicleNo: json['vehicle_no']?.toString() ?? '',
      grnNumber: json['grn_number']?.toString() ?? '',
      grnReceivedDate: json['grn_received_date']?.toString(),
      grnReceivedAmount: _toNullableDouble(json['grn_received_amount']),
      grnDiscrepancyAmount: _toDouble(json['grn_discrepancy_amount']),
      grnStatus: json['grn_status']?.toString() ?? 'PENDING',
      grnNotes: json['grn_notes']?.toString() ?? '',
      billSubmissionStatus:
          json['bill_submission_status']?.toString() ?? 'NOT_SUBMITTED',
      billSubmittedDate: json['bill_submitted_date']?.toString(),
      topSheetNumber: json['top_sheet_number']?.toString(),
      soldAt: DateTime.tryParse(json['sold_at']?.toString() ?? '') ??
          DateTime.now(),
      notes: json['notes']?.toString() ?? '',
      items: parsedItems,
    );
  }
}

class SaleReturnItemModel {
  const SaleReturnItemModel({
    required this.id,
    required this.variantId,
    required this.sku,
    required this.productName,
    required this.size,
    required this.color,
    required this.packSize,
    required this.quantity,
    required this.approvedRestockQty,
    required this.damagedQty,
    required this.refundAmount,
  });

  final String id;
  final String variantId;
  final String sku;
  final String productName;
  final String size;
  final String color;
  final String packSize;
  final int quantity;
  final int approvedRestockQty;
  final int damagedQty;
  final double refundAmount;

  String get variantLabel =>
      [size, color, packSize].where((e) => e.trim().isNotEmpty).join(' • ');

  factory SaleReturnItemModel.fromJson(Map<String, dynamic> json) {
    return SaleReturnItemModel(
      id: json['id']?.toString() ?? '',
      variantId: json['variant']?.toString() ?? '',
      sku: json['sku']?.toString() ?? '',
      productName: json['product_name']?.toString() ?? '',
      size: json['size']?.toString() ?? '',
      color: json['color']?.toString() ?? '',
      packSize: json['pack_size']?.toString() ?? '',
      quantity: _toInt(json['quantity']),
      approvedRestockQty: _toInt(json['approved_restock_qty']),
      damagedQty: _toInt(json['damaged_qty']),
      refundAmount: _toDouble(json['refund_amount']),
    );
  }
}

class SaleReturnModel {
  const SaleReturnModel({
    required this.id,
    required this.returnNumber,
    required this.originalSaleId,
    required this.originalInvoiceNumber,
    this.originalChalanNumber,
    this.customerName,
    this.outletName,
    required this.returnType,
    required this.totalRefundAmount,
    required this.reason,
    required this.inspectionStatus,
    this.inspectedByUsername,
    this.inspectedAt,
    required this.inspectionNotes,
    required this.items,
    required this.createdAt,
  });

  final String id;
  final String returnNumber;
  final String originalSaleId;
  final String originalInvoiceNumber;
  final String? originalChalanNumber;
  final String? customerName;
  final String? outletName;
  final String returnType;
  final double totalRefundAmount;
  final String reason;
  final String inspectionStatus;
  final String? inspectedByUsername;
  final DateTime? inspectedAt;
  final String inspectionNotes;
  final List<SaleReturnItemModel> items;
  final DateTime createdAt;

  int get totalUnits => items.fold(0, (s, i) => s + i.quantity);

  factory SaleReturnModel.fromJson(Map<String, dynamic> json) {
    final itemsRaw = json['items'];
    final parsed = <SaleReturnItemModel>[];
    if (itemsRaw is List) {
      for (final i in itemsRaw) {
        if (i is Map) {
          parsed.add(
            SaleReturnItemModel.fromJson(Map<String, dynamic>.from(i)),
          );
        }
      }
    }

    return SaleReturnModel(
      id: json['id']?.toString() ?? '',
      returnNumber: json['return_number']?.toString() ?? '',
      originalSaleId: json['original_sale']?.toString() ?? '',
      originalInvoiceNumber:
          json['original_invoice_number']?.toString() ?? '',
      originalChalanNumber: json['original_chalan_number']?.toString(),
      customerName: json['customer_name']?.toString(),
      outletName: json['outlet_name']?.toString(),
      returnType: json['return_type']?.toString() ?? 'REFUND',
      totalRefundAmount: _toDouble(json['total_refund_amount']),
      reason: json['reason']?.toString() ?? '',
      inspectionStatus:
          json['inspection_status']?.toString() ?? 'PENDING_INSPECTION',
      inspectedByUsername: json['inspected_by_username']?.toString(),
      inspectedAt: json['inspected_at'] != null
          ? DateTime.tryParse(json['inspected_at'].toString())
          : null,
      inspectionNotes: json['inspection_notes']?.toString() ?? '',
      items: parsed,
      createdAt: DateTime.tryParse(json['created_at']?.toString() ?? '') ??
          DateTime.now(),
    );
  }
}

class AppNotificationModel {
  const AppNotificationModel({
    required this.id,
    required this.notificationType,
    required this.title,
    required this.message,
    required this.referenceType,
    required this.referenceId,
    required this.linkUrl,
    required this.isRead,
    required this.createdAt,
  });

  final String id;
  final String notificationType;
  final String title;
  final String message;
  final String referenceType;
  final String referenceId;
  final String linkUrl;
  final bool isRead;
  final DateTime createdAt;

  AppNotificationModel copyWith({bool? isRead}) {
    return AppNotificationModel(
      id: id,
      notificationType: notificationType,
      title: title,
      message: message,
      referenceType: referenceType,
      referenceId: referenceId,
      linkUrl: linkUrl,
      isRead: isRead ?? this.isRead,
      createdAt: createdAt,
    );
  }

  factory AppNotificationModel.fromJson(Map<String, dynamic> json) {
    return AppNotificationModel(
      id: json['id']?.toString() ?? '',
      notificationType: json['notification_type']?.toString() ?? 'LOW_STOCK',
      title: json['title']?.toString() ?? '',
      message: json['message']?.toString() ?? '',
      referenceType: json['reference_type']?.toString() ?? '',
      referenceId: json['reference_id']?.toString() ?? '',
      linkUrl: json['link_url']?.toString() ?? '',
      isRead: json['is_read'] as bool? ?? false,
      createdAt: DateTime.tryParse(json['created_at']?.toString() ?? '') ??
          DateTime.now(),
    );
  }
}
