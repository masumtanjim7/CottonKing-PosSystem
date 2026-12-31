import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../core/network/api_config.dart';
import '../../core/providers/auth_provider.dart';
import '../../core/theme/app_theme.dart';

Future<void> showServerUrlSheet(BuildContext context) async {
  final auth = context.read<AuthProvider>();
  final controller = TextEditingController(text: auth.baseUrl);
  ServerProbeResult? probeResult;
  var testing = false;
  var autoDetecting = false;

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.card,
    builder: (ctx) {
      return StatefulBuilder(
        builder: (ctx, setSheetState) {
          Future<void> runTest() async {
            setSheetState(() {
              testing = true;
              probeResult = null;
            });
            final res = await auth.testServerUrl(controller.text);
            if (!ctx.mounted) return;
            setSheetState(() {
              testing = false;
              probeResult = res;
            });
          }

          Future<void> runAutoDetect() async {
            setSheetState(() {
              autoDetecting = true;
              probeResult = null;
            });
            final res = await auth.discoverAndSetWorkingServer();
            if (!ctx.mounted) return;
            setSheetState(() {
              autoDetecting = false;
              if (res != null && res.reachable) {
                controller.text = res.url;
                probeResult = res;
              } else {
                probeResult = ServerProbeResult(
                  reachable: false,
                  url: ApiConfig.normalizeBaseUrl(controller.text),
                  message:
                      'No local server responded on saved URL, USB (127.0.0.1), or Emulator (10.0.2.2). Check that start_backend.bat is running.',
                );
              }
            });
          }

          return Padding(
            padding: EdgeInsets.only(
              left: 20,
              right: 20,
              top: 20,
              bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(9),
                        decoration: BoxDecoration(
                          color: AppColors.emerald.withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: AppColors.emerald.withValues(alpha: 0.35),
                          ),
                        ),
                        child: const Icon(
                          Icons.dns_rounded,
                          color: AppColors.emerald,
                          size: 20,
                        ),
                      ),
                      const SizedBox(width: 12),
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Server URL Settings',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                                color: AppColors.textPrimary,
                              ),
                            ),
                            Text(
                              'USB (ADB), Wi-Fi LAN IP, Emulator, or Production HTTPS',
                              style: TextStyle(
                                fontSize: 12,
                                color: AppColors.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  TextField(
                    controller: controller,
                    keyboardType: TextInputType.url,
                    autocorrect: false,
                    style: AppTheme.mono(fontSize: 13),
                    onChanged: (_) {
                      if (probeResult != null) {
                        setSheetState(() => probeResult = null);
                      }
                    },
                    decoration: const InputDecoration(
                      labelText: 'Backend API Base URL',
                      hintText: 'http://192.168.1.50:8000/api/v1',
                      prefixIcon: Icon(
                        Icons.link_rounded,
                        color: AppColors.textSecondary,
                        size: 20,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      _PresetChip(
                        label: 'USB (127.0.0.1)',
                        onTap: () {
                          controller.text = ApiConfig.usbBaseUrl;
                          setSheetState(() => probeResult = null);
                        },
                      ),
                      _PresetChip(
                        label: 'Android Emulator',
                        onTap: () {
                          controller.text = ApiConfig.emulatorBaseUrl;
                          setSheetState(() => probeResult = null);
                        },
                      ),
                      _PresetChip(
                        label: 'LAN Template',
                        onTap: () {
                          controller.text = 'http://192.168.0.100:8000/api/v1';
                          setSheetState(() => probeResult = null);
                        },
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),

                  // 1-Tap Test Connection + Auto-Detect Row
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: (testing || autoDetecting) ? null : runTest,
                          icon: testing
                              ? const SizedBox(
                                  width: 15,
                                  height: 15,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: AppColors.emerald,
                                  ),
                                )
                              : const Icon(
                                  Icons.wifi_tethering_rounded,
                                  size: 17,
                                  color: AppColors.emeraldLight,
                                ),
                          label: Text(
                            testing ? 'Testing...' : 'Test Connection',
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      OutlinedButton.icon(
                        onPressed:
                            (testing || autoDetecting) ? null : runAutoDetect,
                        icon: autoDetecting
                            ? const SizedBox(
                                width: 15,
                                height: 15,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: AppColors.info,
                                ),
                              )
                            : const Icon(
                                Icons.auto_fix_high_rounded,
                                size: 17,
                                color: AppColors.info,
                              ),
                        label: const Text('Auto'),
                      ),
                    ],
                  ),

                  if (probeResult != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: (probeResult!.reachable
                                ? AppColors.emerald
                                : AppColors.danger)
                            .withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: (probeResult!.reachable
                                  ? AppColors.emerald
                                  : AppColors.danger)
                              .withValues(alpha: 0.45),
                        ),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(
                            probeResult!.reachable
                                ? Icons.check_circle_rounded
                                : Icons.error_outline_rounded,
                            color: probeResult!.reachable
                                ? AppColors.emerald
                                : AppColors.danger,
                            size: 18,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              probeResult!.message,
                              style: TextStyle(
                                fontSize: 12,
                                height: 1.35,
                                color: probeResult!.reachable
                                    ? AppColors.emeraldLight
                                    : const Color(0xFFFCA5A5),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],

                  const SizedBox(height: 18),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: () => Navigator.of(ctx).pop(),
                          child: const Text('Cancel'),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        flex: 2,
                        child: ElevatedButton.icon(
                          onPressed: () async {
                            final normalized = ApiConfig.normalizeBaseUrl(
                              controller.text,
                            );
                            await auth.updateServerUrl(normalized);
                            if (!ctx.mounted) return;
                            Navigator.of(ctx).pop();
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text('API server set to $normalized'),
                              ),
                            );
                          },
                          icon: const Icon(Icons.check_rounded, size: 18),
                          label: const Text('Save Server URL'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          );
        },
      );
    },
  );

  controller.dispose();
}

class _PresetChip extends StatelessWidget {
  const _PresetChip({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: AppColors.background,
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: AppColors.border),
        ),
        child: Text(
          label,
          style: const TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w600,
            color: AppColors.emeraldLight,
          ),
        ),
      ),
    );
  }
}
