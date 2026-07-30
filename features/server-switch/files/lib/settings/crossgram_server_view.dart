import 'dart:async';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../components/app_interactive_surface.dart';
import '../components/desktop_content_constraint.dart';
import '../components/ui_components.dart';
import '../tdlib/td_client.dart';
import '../theme/app_theme.dart';
import 'crossgram_server_config.dart';

class CrossgramServerView extends StatefulWidget {
  const CrossgramServerView({super.key, this.slot, this.onSaved});

  final int? slot;
  final VoidCallback? onSaved;

  @override
  State<CrossgramServerView> createState() => _CrossgramServerViewState();
}

class _CrossgramServerViewState extends State<CrossgramServerView> {
  final _configuration = TextEditingController();
  bool _loading = true;
  bool _saving = false;
  String? _error;

  int get _slot => widget.slot ?? TdClient.shared.activeSlot;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    final preferences = await SharedPreferences.getInstance();
    final raw = CrossgramServerConfigurationStore.loadRaw(preferences, _slot);
    if (!mounted) return;
    _configuration.text = raw;
    setState(() => _loading = false);
  }

  @override
  void dispose() {
    _configuration.dispose();
    super.dispose();
  }

  Future<void> _saveCustom() async {
    if (_saving) return;
    CrossgramServerConfiguration parsed;
    try {
      parsed = CrossgramServerConfiguration.parse(_configuration.text);
    } on FormatException catch (error) {
      setState(() => _error = error.message);
      return;
    }
    await _apply(parsed);
  }

  Future<void> _useOfficial() => _apply(null);

  Future<void> _apply(CrossgramServerConfiguration? configuration) async {
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      if (TdClient.shared.hasActiveClient) {
        await TdClient.shared.applyServerConfiguration(_slot, configuration);
      } else {
        final preferences = await SharedPreferences.getInstance();
        if (configuration == null) {
          await CrossgramServerConfigurationStore.clear(preferences, _slot);
        } else {
          await CrossgramServerConfigurationStore.save(
            preferences,
            _slot,
            configuration,
          );
        }
      }
      widget.onSaved?.call();
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = '$error';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Scaffold(
      backgroundColor: colors.groupedBackground,
      body: Column(
        children: [
          NavHeader(
            title: 'Server',
            onBack: () => Navigator.of(context).pop(),
            trailing: AppInteractiveSurface(
              semanticLabel: 'Save server configuration',
              onTap: _loading || _saving ? null : _saveCustom,
              enabled: !_loading && !_saving,
              borderRadius: BorderRadius.circular(8),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: Text(
                  'Save',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                    color: _loading || _saving
                        ? AppTheme.brand.withValues(alpha: 0.4)
                        : AppTheme.brand,
                  ),
                ),
              ),
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(
                    child: SizedBox(
                      width: 24,
                      height: 24,
                      child: CircularProgressIndicator.adaptive(strokeWidth: 2),
                    ),
                  )
                : DesktopContentConstraint(
                    child: ListView(
                      padding: const EdgeInsets.fromLTRB(12, 14, 12, 24),
                      children: [
                        Container(
                          height: 360,
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: colors.card,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: _error == null
                                  ? colors.divider
                                  : AppTheme.tagRed,
                              width: 0.8,
                            ),
                          ),
                          child: TextField(
                            key: const ValueKey(
                              'crossgramServerConfigurationField',
                            ),
                            controller: _configuration,
                            enabled: !_saving,
                            maxLines: null,
                            expands: true,
                            keyboardType: TextInputType.multiline,
                            autocorrect: false,
                            enableSuggestions: false,
                            textAlignVertical: TextAlignVertical.top,
                            style: TextStyle(
                              fontFamily: 'monospace',
                              fontSize: 13,
                              color: colors.textPrimary,
                            ),
                            cursorColor: AppTheme.brand,
                            decoration: InputDecoration(
                              isCollapsed: true,
                              border: InputBorder.none,
                              hintText:
                                  '{\n  "name": "My server",\n  "host": "127.0.0.1",\n  "port": 443,\n  "rsa_key": "-----BEGIN RSA PUBLIC KEY-----..."\n}',
                              hintStyle: TextStyle(color: colors.textTertiary),
                            ),
                          ),
                        ),
                        if (_error != null)
                          Padding(
                            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                            child: Text(
                              _error!,
                              style: TextStyle(
                                fontSize: 13,
                                color: AppTheme.tagRed,
                              ),
                            ),
                          ),
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
                          child: Text(
                            'The configuration is stored separately for account slot $_slot. '
                            'Saving closes and recreates only that TDLib client. Official and '
                            'custom servers use isolated databases.',
                            style: TextStyle(
                              fontSize: 13,
                              color: colors.textSecondary,
                            ),
                          ),
                        ),
                        AppInteractiveSurface(
                          semanticLabel: 'Use official Telegram servers',
                          onTap: _saving ? null : _useOfficial,
                          enabled: !_saving,
                          borderRadius: BorderRadius.circular(12),
                          child: Container(
                            height: 52,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: colors.card,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Text(
                              'Use official Telegram servers',
                              style: TextStyle(
                                fontSize: 16,
                                color: AppTheme.brand,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}
