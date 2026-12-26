from django.contrib.auth import get_user_model
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import StaffProfile

User = get_user_model()


@receiver(post_save, sender=User)
def create_staff_profile_for_new_user(sender, instance, created, **kwargs):
    """Automatically create a StaffProfile whenever a new Django User is created."""
    if created:
        default_role = (
            StaffProfile.Role.SUPERADMIN
            if instance.is_superuser
            else StaffProfile.Role.CASHIER
        )
        StaffProfile.objects.get_or_create(
            user=instance,
            defaults={"role": default_role},
        )
