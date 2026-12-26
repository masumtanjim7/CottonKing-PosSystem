from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import AccountViewSet, JournalEntryViewSet

router = DefaultRouter()
router.register(r"accounts", AccountViewSet, basename="account")
router.register(r"journals", JournalEntryViewSet, basename="journal-entry")

urlpatterns = [
    path("", include(router.urls)),
]
