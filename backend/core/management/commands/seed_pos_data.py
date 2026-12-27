from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction

from accounting.models import ExpenseCategory
from accounting.services import ensure_default_accounts
from catalog.models import Category, Product, ProductVariant, UnitOfMeasure, VariantBarcode
from core.models import Branch, BusinessSetting
from inventory.models import BranchStock, StockMovement
from inventory.services import adjust_stock
from parties.models import Customer, CustomerGroup, CustomerOutlet, Vendor, VendorGroup


class Command(BaseCommand):
    help = "Idempotently seed demo data for CottonKing's single-warehouse B2B wholesale & retail POS."

    @transaction.atomic
    def handle(self, *args, **options):
        # 1. BusinessSetting (singleton)
        setting = BusinessSetting.get_solo()
        setting.company_name = "CottonKing"
        setting.currency_symbol = "৳"
        setting.default_vat_rate = Decimal("5.00")
        setting.receipt_header = "CottonKing — B2B Wholesale & Retail Distribution"
        setting.receipt_footer = "Thank you for partnering with CottonKing! Quality guaranteed."
        setting.tax_registration_no = "BIN-004812937-0102"
        setting.save()

        # 2. Single Primary Warehouse
        warehouse, _ = Branch.objects.update_or_create(
            code="WH-01",
            defaults={
                "name": "CottonKing Main Warehouse",
                "branch_type": Branch.BranchType.WAREHOUSE,
                "address": "Plot 14, BSCIC Industrial Estate, Tongi, Gazipur",
                "phone": "+8801711000100",
                "email": "warehouse@cottonking.com.bd",
                "is_active": True,
            },
        )

        # 3. Default Chart of Accounts & Operating Expense Categories
        accounts = ensure_default_accounts()
        expense_cat_names = [
            "Warehouse Rent",
            "Transport & Delivery Fare",
            "Utilities & Electricity",
            "Staff Salary",
            "Office & Tea/Snacks",
        ]
        for cat_name in expense_cat_names:
            ExpenseCategory.objects.get_or_create(
                name=cat_name,
                defaults={"account": accounts["5100"], "is_active": True},
            )

        # 4. Units of Measure
        uom_specs = [
            ("Piece", "PCS", Decimal("1.00")),
            ("Pair", "PAIR", Decimal("1.00")),
            ("Dozen", "DOZ", Decimal("12.00")),
            ("Box", "BOX", Decimal("6.00")),
        ]
        uoms = {}
        for name, short_code, multiplier in uom_specs:
            uom, _ = UnitOfMeasure.objects.get_or_create(
                short_code=short_code,
                defaults={"name": name, "base_multiplier": multiplier},
            )
            uoms[short_code] = uom

        # 5. Categories
        category_specs = [
            ("Socks", "socks"),
            ("Underwear", "underwear"),
            ("Vests", "vests"),
        ]
        categories = {}
        for name, slug in category_specs:
            cat, _ = Category.objects.get_or_create(
                slug=slug,
                defaults={"name": name, "is_active": True},
            )
            categories[slug] = cat

        # 6. 5 Realistic CottonKing Products + 15 ProductVariants stocked in WH-01
        product_specs = [
            {
                "name": "CottonKing Combed Cotton Ankle Socks",
                "category": categories["socks"],
                "uom": uoms["PAIR"],
                "vat_rate": Decimal("5.00"),
                "description": "Breathable combed cotton everyday ankle socks with reinforced heel and toe.",
                "variants": [
                    ("CK-SCK-ANK-BLK-1P", "8941001000014", "10001", "Free Size", "Black", "1-Pair", "65.00", "130.00", "95.00", 25, 300),
                    ("CK-SCK-ANK-WHT-3P", "8941001000021", "10002", "Free Size", "White", "3-Pack", "180.00", "350.00", "260.00", 20, 220),
                    ("CK-SCK-ANK-AST-12P", "8941001000038", "10003", "Free Size", "Assorted", "12-Pack", "680.00", "1250.00", "950.00", 15, 140),
                ],
            },
            {
                "name": "CottonKing Executive Formal Crew Socks",
                "category": categories["socks"],
                "uom": uoms["PAIR"],
                "vat_rate": Decimal("5.00"),
                "description": "Anti-odor mercerized cotton formal crew socks for office wear.",
                "variants": [
                    ("CK-SCK-FRM-NVY-1P", "8941001000045", "10004", "Free Size", "Navy", "1-Pair", "80.00", "160.00", "115.00", 20, 260),
                    ("CK-SCK-FRM-CHR-3P", "8941001000052", "10005", "Free Size", "Charcoal", "3-Pack", "225.00", "440.00", "320.00", 15, 180),
                    ("CK-SCK-FRM-BLK-6P", "8941001000069", "10006", "Free Size", "Black", "6-Pack Box", "430.00", "820.00", "610.00", 12, 110),
                ],
            },
            {
                "name": "CottonKing Classic Stretch Boxer Brief",
                "category": categories["underwear"],
                "uom": uoms["PCS"],
                "vat_rate": Decimal("5.00"),
                "description": "95% combed cotton 5% elastane comfort waistband boxer briefs.",
                "variants": [
                    ("CK-UND-BOX-M-BLK", "8941001000076", "10007", "M", "Black", "1pc", "165.00", "320.00", "235.00", 20, 240),
                    ("CK-UND-BOX-L-NVY", "8941001000083", "10008", "L", "Navy", "1pc", "165.00", "320.00", "235.00", 20, 250),
                    ("CK-UND-BOX-XL-GRY-3P", "8941001000090", "10009", "XL", "Grey Melange", "3-Pack", "460.00", "890.00", "660.00", 12, 150),
                ],
            },
            {
                "name": "CottonKing Essential Ribbed Trunk",
                "category": categories["underwear"],
                "uom": uoms["PCS"],
                "vat_rate": Decimal("5.00"),
                "description": "Soft ribbed cotton trunks designed for humid tropical weather.",
                "variants": [
                    ("CK-UND-TRK-S-ASH", "8941001000106", "10010", "S", "Ash", "1pc", "140.00", "270.00", "200.00", 15, 190),
                    ("CK-UND-TRK-M-MRN", "8941001000113", "10011", "M", "Maroon", "1pc", "140.00", "270.00", "200.00", 15, 210),
                    ("CK-UND-TRK-L-AST-3P", "8941001000120", "10012", "L", "Assorted", "3-Pack", "395.00", "760.00", "570.00", 10, 130),
                ],
            },
            {
                "name": "CottonKing 100% Cotton Ribbed Sleeveless Vest",
                "category": categories["vests"],
                "uom": uoms["PCS"],
                "vat_rate": Decimal("5.00"),
                "description": "Ultra-soft 100% pure cotton sleeveless vest with durable rib knit.",
                "variants": [
                    ("CK-VST-SLV-M-WHT", "8941001000137", "10013", "M", "White", "1pc", "115.00", "220.00", "165.00", 25, 320),
                    ("CK-VST-SLV-L-WHT", "8941001000144", "10014", "L", "White", "1pc", "120.00", "230.00", "170.00", 25, 280),
                    ("CK-VST-SLV-XL-BLK-3P", "8941001000151", "10015", "XL", "Black", "3-Pack", "335.00", "650.00", "485.00", 12, 140),
                ],
            },
        ]

        seeded_variants: list[ProductVariant] = []
        stocks_seeded = 0
        for p_spec in product_specs:
            product, _ = Product.objects.get_or_create(
                name=p_spec["name"],
                defaults={
                    "category": p_spec["category"],
                    "brand": "CottonKing",
                    "uom": p_spec["uom"],
                    "description": p_spec["description"],
                    "vat_rate": p_spec["vat_rate"],
                    "is_active": True,
                },
            )
            for (
                sku,
                barcode,
                base_barcode,
                size,
                color,
                pack_size,
                cost_price,
                mrp_price,
                trade_price,
                low_thresh,
                wh_qty,
            ) in p_spec["variants"]:
                variant, created = ProductVariant.objects.get_or_create(
                    sku=sku,
                    defaults={
                        "product": product,
                        "barcode": barcode,
                        "base_barcode": base_barcode,
                        "size": size,
                        "color": color,
                        "pack_size": pack_size,
                        "cost_price": Decimal(cost_price),
                        "retail_price": Decimal(mrp_price),
                        "mrp": Decimal(mrp_price),
                        "wholesale_price": Decimal(trade_price),
                        "trade_price": Decimal(trade_price),
                        "low_stock_threshold": low_thresh,
                        "is_active": True,
                    },
                )
                if not created:
                    changed = False
                    if not variant.base_barcode:
                        variant.base_barcode = base_barcode
                        changed = True
                    if variant.mrp == Decimal("0.00"):
                        variant.mrp = Decimal(mrp_price)
                        changed = True
                    if variant.trade_price == Decimal("0.00"):
                        variant.trade_price = Decimal(trade_price)
                        changed = True
                    if changed:
                        variant.save()

                seeded_variants.append(variant)

                if not BranchStock.objects.filter(branch=warehouse, variant=variant).exists():
                    adjust_stock(
                        branch=warehouse,
                        variant=variant,
                        quantity_change=wh_qty,
                        movement_type=StockMovement.MovementType.ADJUSTMENT,
                        user=None,
                        reference_id="SEED-WH-INITIAL",
                        notes="Initial warehouse stock balance",
                    )
                    stocks_seeded += 1

        variants_count = len(seeded_variants)

        # 7. Customer Groups, Walk-in & B2B Wholesale Clients with Dhaka Outlets & Barcode Prefixes
        walkin_group, _ = CustomerGroup.objects.get_or_create(
            name="Walk-in",
            defaults={"default_discount_percent": Decimal("0.00"), "is_active": True},
        )
        wholesale_group, _ = CustomerGroup.objects.get_or_create(
            name="Wholesale",
            defaults={"default_discount_percent": Decimal("15.00"), "is_active": True},
        )

        Customer.objects.get_or_create(
            phone="+8801711223344",
            defaults={
                "name": "Walk-in Customer",
                "email": "walkin@cottonking.com.bd",
                "address": "Tongi / Dhaka Retail Counter",
                "group": walkin_group,
                "loyalty_points": 0,
            },
        )

        b2b_clients = [
            {
                "name": "Shwapno",
                "phone": "+8801711100001",
                "email": "procurement@shwapno.com",
                "address": "Novo Tower, 270 Tejgaon I/A, Dhaka 1208",
                "barcode_prefix": "33",
                "outlets": [
                    ("Shwapno Mirpur 10", "SHW-MRP10", "Kamrul Hasan", "+8801711100101", "Plot 12, Begum Rokeya Sarani, Mirpur-10, Dhaka"),
                    ("Shwapno Uttara", "SHW-UTR07", "Mahmudul Karim", "+8801711100102", "House 18, Road 7, Sector 7, Uttara, Dhaka"),
                    ("Shwapno Dhanmondi 27", "SHW-DMD27", "Nusrat Jahan", "+8801711100103", "House 45, Road 27, Dhanmondi, Dhaka"),
                ],
            },
            {
                "name": "Meena Bazar",
                "phone": "+8801711100002",
                "email": "supplychain@meenabazar.com.bd",
                "address": "House 44, Road 16 (Old 27), Dhanmondi, Dhaka",
                "barcode_prefix": "55",
                "outlets": [
                    ("Meena Bazar Dhanmondi", "MNB-DMD01", "Tariqul Islam", "+8801711100201", "House 44, Satmasjid Road, Dhanmondi, Dhaka"),
                    ("Meena Bazar Banani", "MNB-BNN01", "Farhana Akter", "+8801711100202", "House 62, Road 11, Block F, Banani, Dhaka"),
                    ("Meena Bazar Gulshan 2", "MNB-GLS02", "Sajid Rahman", "+8801711100203", "Road 71, Circle 2, Gulshan, Dhaka"),
                ],
            },
            {
                "name": "Arogga",
                "phone": "+8801711100003",
                "email": "merchandising@arogga.com",
                "address": "Tejgaon Industrial Area, Dhaka 1208",
                "barcode_prefix": "77",
                "outlets": [
                    ("Arogga Central Hub", "ARG-HUB01", "Shafiqul Alam", "+8801711100301", "Warehouse 5, Nabisco Link Road, Tejgaon, Dhaka"),
                    ("Arogga Mohakhali Depot", "ARG-MHK02", "Rashedul Haque", "+8801711100302", "House 29, Mohakhali DOHS Link, Dhaka"),
                ],
            },
        ]

        outlets_seeded = 0
        prefixed_customers: list[Customer] = []
        for client_spec in b2b_clients:
            customer, created = Customer.objects.get_or_create(
                phone=client_spec["phone"],
                defaults={
                    "name": client_spec["name"],
                    "email": client_spec["email"],
                    "address": client_spec["address"],
                    "barcode_prefix": client_spec["barcode_prefix"],
                    "group": wholesale_group,
                    "is_active": True,
                },
            )
            if not created and not customer.barcode_prefix:
                customer.barcode_prefix = client_spec["barcode_prefix"]
                customer.save(update_fields=["barcode_prefix", "updated_at"])
            prefixed_customers.append(customer)

            for outlet_name, code, contact, phone, addr in client_spec["outlets"]:
                _, outlet_created = CustomerOutlet.objects.get_or_create(
                    customer=customer,
                    name=outlet_name,
                    defaults={
                        "outlet_code": code,
                        "contact_person": contact,
                        "phone": phone,
                        "address": addr,
                        "is_active": True,
                    },
                )
                if outlet_created:
                    outlets_seeded += 1

        # 7b. Sample VariantBarcode mappings ({prefix}{base_barcode}) pointing to each Mother Variant
        barcodes_seeded = 0
        for variant in seeded_variants:
            if not variant.base_barcode:
                continue
            for customer in prefixed_customers:
                if not customer.barcode_prefix:
                    continue
                client_code = f"{customer.barcode_prefix}{variant.base_barcode}"
                attrs = " ".join(v for v in (variant.size, variant.color, variant.pack_size) if v)
                client_item_name = f"{customer.name} — {variant.product.name.replace('CottonKing ', '')} ({attrs})".strip()
                _, vb_created = VariantBarcode.objects.get_or_create(
                    barcode=client_code,
                    defaults={
                        "variant": variant,
                        "customer": customer,
                        "client_item_name": client_item_name[:255],
                        "is_active": True,
                    },
                )
                if vb_created:
                    barcodes_seeded += 1

        # 8. Vendor Group & Sample Vendor
        vendor_group, _ = VendorGroup.objects.get_or_create(
            name="Local Knitwear & Hosiery Mills",
            defaults={"is_active": True},
        )
        Vendor.objects.get_or_create(
            phone="+8801911334455",
            defaults={
                "name": "Haji Abdur Rahman",
                "company_name": "Narayanganj Fine Cotton Mills Ltd.",
                "email": "sales@nfcmills.com.bd",
                "address": "Fatullah Industrial Area, Narayanganj",
                "group": vendor_group,
            },
        )

        self.stdout.write(
            self.style.SUCCESS(
                f"CottonKing B2B POS demo data seeded: 1 warehouse ({warehouse.code}), "
                f"{len(accounts)} accounts, {len(uoms)} UOMs, {len(categories)} categories, "
                f"{len(product_specs)} products, {variants_count} variants "
                f"({stocks_seeded} new warehouse stock records, {barcodes_seeded} new client barcodes), "
                f"3 B2B clients ({outlets_seeded} new Dhaka outlets)."
            )
        )
