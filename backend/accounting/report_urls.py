from django.urls import path

from .views import DashboardSummaryView, ProfitLossView, TrialBalanceView

urlpatterns = [
    path("dashboard-summary/", DashboardSummaryView.as_view(), name="report-dashboard-summary"),
    path("trial-balance/", TrialBalanceView.as_view(), name="report-trial-balance"),
    path("profit-loss/", ProfitLossView.as_view(), name="report-profit-loss"),
]
