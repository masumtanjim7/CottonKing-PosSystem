from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction

from accounting.services import ensure_default_accounts
from catalog.models import Category, Product, ProductVariant, UnitOfMeasure
from core.models import Branch, BusinessSetting
from inventory.models import BranchStock, StockMovement
from inventory.services import adjust_stock
from parties.models import Customer, CustomerGroup, Vendor, VendorGroup


class Command(BaseCommand):
    help = "Idempotently seed demo data for the CottonKing POS system."

    @transaction.atomic
    def handle(self, *args, **options):
        # 1. BusinessSetting (singleton)
        setting = BusinessSetting.get_solo()
        setting.company_name = "CottonKing"
        setting.currency_symbol = "৳"
        setting.default_vat_rate = Decimal("5.00")
        setting.receipt_header = "CottonKing — Premium Everyday Essentials"
        setting.receipt_footer = "Thank you for shopping at CottonKing! Exchange within 7 days with receipt."
        setting.tax_registration_no = "BIN-004812937-0102"
        setting.save()

        # 2. Branches
        warehouse, _ = Branch.objects.get_or_create(
            code="WH-01",
            defaults={
                "name": "Central Warehouse",
                "branch_type": Branch.BranchType.WAREHOUSE,
                "address": "Plot 14, BSCIC Industrial Estate, Tongi, Gazipur",
                "phone": "+8801711000100",
                "email": "warehouse@cottonking.com.bd",
                "is_active": True,
            },
        )
        outlet, _ = Branch.objects.get_or_create(
            code="BR-01",
            defaults={
                "name": "Mirpur Flagship Outlet",
                "branch_type": Branch.BranchType.OUTLET,
                "address": "House 22, Road 3, Mirpur-10 Circle, Dhaka 1216",
                "phone": "+8801711000101",
                "email": "mirpur@cottonking.com.bd",
                "is_active": True,
            },
        )

        # 3. Default Chart of Accounts
        accounts = ensure_default_accounts()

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

        # 6. 5 Realistic CottonKing Products + 15 ProductVariants
        product_specs = [
            {
                "name": "CottonKing Combed Cotton Ankle Socks",
                "category": categories["socks"],
                "uom": uoms["PAIR"],
                "vat_rate": Decimal("5.00"),
                "description": "Breathable combed cotton everyday ankle socks with reinforced heel and toe.",
                "variants": [
                    ("CK-SCK-ANK-BLK-1P", "8941001000014", "Free Size", "Black", "1-Pair", "65.00", "130.00", "95.00", 20, 150, 40),
                    ("CK-SCK-ANK-WHT-3P", "8941001000021", "Free Size", "White", "3-Pack", "180.00", "350.00", "260.00", 15, 100, 25),
                    ("CK-SCK-ANK-AST-12P", "8941001000038", "Free Size", "Assorted", "12-Pack", "680.00", "1250.00", "950.00", 10, 60, 12),
                ],
            },
            {
                "name": "CottonKing Executive Formal Crew Socks",
                "category": categories["socks"],
                "uom": uoms["PAIR"],
                "vat_rate": Decimal("5.00"),
                "description": "Anti-odor mercerized cotton formal crew socks for office wear.",
                "variants": [
                    ("CK-SCK-FRM-NVY-1P", "8941001000045", "Free Size", "Navy", "1-Pair", "80.00", "160.00", "115.00", 15, 120, 30),
                    ("CK-SCK-FRM-CHR-3P", "8941001000052", "Free Size", "Charcoal", "3-Pack", "225.00", "440.00", "320.00", 12, 90, 20),
                    ("CK-SCK-FRM-BLK-6P", "8941001000069", "Free Size", "Black", "6-Pack Box", "430.00", "820.00", "610.00", 10, 50, 8),
                ],
            },
            {
                "name": "CottonKing Classic Stretch Boxer Brief",
                "category": categories["underwear"],
                "uom": uoms["PCS"],
                "vat_rate": Decimal("5.00"),
                "description": "95% combed cotton 5% elastane comfort waistband boxer briefs.",
                "variants": [
                    ("CK-UND-BOX-M-BLK", "8941001000076", "M", "Black", "1pc", "165.00", "320.00", "235.00", 15, 110, 28),
                    ("CK-UND-BOX-L-NVY", "8941001000083", "L", "Navy", "1pc", "165.00", "320.00", "235.00", 15, 115, 32),
                    ("CK-UND-BOX-XL-GRY-3P", "8941001000090", "XL", "Grey Melange", "3-Pack", "460.00", "890.00", "660.00", 10, 75, 15),
                ],
            },
            {
                "name": "CottonKing Essential Ribbed Trunk",
                "category": categories["underwear"],
                "uom": uoms["PCS"],
                "vat_rate": Decimal("5.00"),
                "description": "Soft ribbed cotton trunks designed for humid tropical weather.",
                "variants": [
                    ("CK-UND-TRK-S-ASH", "8941001000106", "S", "Ash", "1pc", "140.00", "270.00", "200.00", 12, 85, 18),
                    ("CK-UND-TRK-M-MRN", "8941001000113", "M", "Maroon", "1pc", "140.00", "270.00", "200.00", 12, 95, 22),
                    ("CK-UND-TRK-L-AST-3P", "8941001000120", "L", "Assorted", "3-Pack", "395.00", "760.00", "570.00", 10, 65, 10),
                ],
            },
            {
                "name": "CottonKing 100% Cotton Ribbed Sleeveless Vest",
                "category": categories["vests"],
                "uom": uoms["PCS"],
                "vat_rate": Decimal("5.00"),
                "description": "Ultra-soft 100% pure cotton sleeveless vest with durable rib knit.",
                "variants": [
                    ("CK-VST-SLV-M-WHT", "8941001000137", "M", "White", "1pc", "115.00", "220.00", "165.00", 20, 140, 35),
                    ("CK-VST-SLV-L-WHT", "8941001000144", "L", "White", "1pc", "120.00", "230.00", "170.00", 20, 130, 30),
                    ("CK-VST-SLV-XL-BLK-3P", "8941001000151", "XL", "Black", "3-Pack", "335.00", "650.00", "485.00", 10, 70, 9),
                ],
            },
        ]

        variants_count = 0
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
                size,
                color,
                pack_size,
                cost_price,
                retail_price,
                wholesale_price,
                low_thresh,
                wh_qty,
                br_qty,
            ) in p_spec["variants"]:
                variant, _ = ProductVariant.objects.get_or_create(
                    sku=sku,
                    defaults={
                        "product": product,
                        "barcode": barcode,
                        "size": size,
                        "color": color,
                        "pack_size": pack_size,
                        "cost_price": Decimal(cost_price),
                        "retail_price": Decimal(retail_price),
                        "wholesale_price": Decimal(wholesale_price),
                        "low_stock_threshold": low_thresh,
                        "is_active": True,
                    },
                )
                variants_count += 1

                # Seed initial stock idempotently (only when BranchStock row does not yet exist)
                for branch, initial_qty in ((warehouse, wh_qty), (outlet, br_qty)):
                    if not BranchStock.objects.filter(branch=branch, variant=variant).exists():
                        adjust_stock(
                            branch=branch,
                            variant=variant,
                            quantity_change=initial_qty,
                            movement_type=StockMovement.MovementType.ADJUSTMENT,
                            user=None,
                            reference_id="SEED-INITIAL",
                            notes="Initial seeded stock balance",
                        )
                        stocks_seeded += 1

        # 7. Parties: CustomerGroups, Customers, VendorGroup, Vendor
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
                "address": "Mirpur-10, Dhaka",
                "group": walkin_group,
                "loyalty_points": 0,
            },
        )
        Customer.objects.get_or_create(
            phone="+8801811223355",
            defaults={
                "name": "New Market Fashion House",
                "email": "orders@nmfashion.com.bd",
                "address": "Shop 42, Dhaka New Market, Dhaka",
                "group": wholesale_group,
                "loyalty_points": 250,
            },
        )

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
                f"CottonKing POS demo data seeded successfully: "
                f"2 branches, {len(accounts)} accounts, {len(uoms)} UOMs, "
                f"{len(categories)} categories, {len(product_specs)} products, "
                f"{variants_count} variants ({stocks_seeded} new branch stock records)."
            )
        )
