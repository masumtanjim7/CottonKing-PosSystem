from django.urls import path

from .views import (
    ChangePasswordView,
    ForgotPasswordView,
    LoginView,
    MeView,
    PinSwitchView,
    RefreshView,
)

urlpatterns = [
    path("login/", LoginView.as_view(), name="auth-login"),
    path("token/", LoginView.as_view(), name="auth-token"),
    path("refresh/", RefreshView.as_view(), name="auth-refresh"),
    path("me/", MeView.as_view(), name="auth-me"),
    path("forgot-password/", ForgotPasswordView.as_view(), name="auth-forgot-password"),
    path("change-password/", ChangePasswordView.as_view(), name="auth-change-password"),
    path("pin-switch/", PinSwitchView.as_view(), name="auth-pin-switch"),
]
