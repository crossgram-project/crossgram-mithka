import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:shared_preferences/shared_preferences.dart';

const crossgramTdlibOptionName = 'x_crossgram_server_configuration';
const crossgramFallbackApiId = 1;
const crossgramFallbackApiHash = '00000000000000000000000000000000';

class CrossgramTelegramApiIdentity {
  const CrossgramTelegramApiIdentity({
    required this.apiId,
    required this.apiHash,
  });

  final int apiId;
  final String apiHash;
}

CrossgramTelegramApiIdentity? resolveCrossgramTelegramApiIdentity({
  required bool customApiEnabled,
  required int customApiId,
  required String customApiHash,
  required int builtInApiId,
  required String builtInApiHash,
  required bool hasCustomServer,
}) {
  final normalizedCustomHash = customApiHash.trim();
  if (customApiEnabled && customApiId > 0 && normalizedCustomHash.isNotEmpty) {
    return CrossgramTelegramApiIdentity(
      apiId: customApiId,
      apiHash: normalizedCustomHash,
    );
  }

  final normalizedBuiltInHash = builtInApiHash.trim();
  if (builtInApiId > 0 && normalizedBuiltInHash.isNotEmpty) {
    return CrossgramTelegramApiIdentity(
      apiId: builtInApiId,
      apiHash: normalizedBuiltInHash,
    );
  }

  if (hasCustomServer) {
    return const CrossgramTelegramApiIdentity(
      apiId: crossgramFallbackApiId,
      apiHash: crossgramFallbackApiHash,
    );
  }
  return null;
}

class CrossgramServerDc {
  const CrossgramServerDc({
    required this.id,
    required this.ip,
    required this.port,
  });

  final int id;
  final String ip;
  final int port;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'ip': ip,
    'port': port,
  };
}

class CrossgramServerConfiguration {
  const CrossgramServerConfiguration({
    required this.id,
    required this.name,
    required this.enableSpecialConfig,
    required this.host,
    required this.port,
    required this.rsaKey,
    required this.datacenters,
  });

  final String id;
  final String name;
  final bool enableSpecialConfig;
  final String host;
  final int port;
  final String rsaKey;
  final List<CrossgramServerDc> datacenters;

  String get databaseNamespace => _hashPrefix(id, 20);

  static CrossgramServerConfiguration parse(String input) {
    if (input.trim().isEmpty) {
      throw const FormatException(
        'Server configuration must be a JSON object.',
      );
    }
    late final dynamic decoded;
    try {
      decoded = jsonDecode(input);
    } on FormatException catch (error) {
      throw FormatException(
        'Server configuration is invalid JSON: ${error.message}',
      );
    }
    if (decoded is! Map<String, dynamic>) {
      throw const FormatException(
        'Server configuration must be a JSON object.',
      );
    }

    final name = _requiredString(decoded['name'], 'name');
    final host = _requiredIp(decoded['host'], 'host');
    final port = _requiredPort(decoded['port'], 'port');
    final rsaKey = _requiredString(decoded['rsa_key'], 'rsa_key');
    if (!rsaKey.startsWith('-----BEGIN RSA PUBLIC KEY-----') ||
        !rsaKey.endsWith('-----END RSA PUBLIC KEY-----')) {
      throw const FormatException(
        'rsa_key must be a PKCS#1 RSA public key PEM.',
      );
    }

    final special = decoded['enable_special_config'] ?? true;
    if (special is! bool) {
      throw const FormatException('enable_special_config must be a boolean.');
    }

    final datacenters = <CrossgramServerDc>[];
    final ids = <int>{};
    final rawDatacenters = decoded['dcs'];
    if (rawDatacenters != null) {
      if (rawDatacenters is! List) {
        throw const FormatException('dcs must be an array.');
      }
      for (var index = 0; index < rawDatacenters.length; index += 1) {
        final raw = rawDatacenters[index];
        if (raw is! Map<String, dynamic>) {
          throw FormatException('dcs[$index] must be an object.');
        }
        final id = raw['id'];
        if (id is! int || id < 1 || id > 1000) {
          throw FormatException(
            'dcs[$index].id must be an integer between 1 and 1000.',
          );
        }
        if (!ids.add(id)) {
          throw FormatException('dcs contains duplicate id $id.');
        }
        datacenters.add(
          CrossgramServerDc(
            id: id,
            ip: _requiredIp(raw['ip'], 'dcs[$index].ip'),
            port: _requiredPort(raw['port'], 'dcs[$index].port'),
          ),
        );
      }
    }
    for (var id = 1; id <= 5; id += 1) {
      if (ids.add(id)) {
        datacenters.add(CrossgramServerDc(id: id, ip: host, port: port));
      }
    }
    datacenters.sort((left, right) => left.id.compareTo(right.id));

    final canonical = <String, dynamic>{
      'enable_special_config': special,
      'host': host,
      'port': port,
      'rsa_key': rsaKey,
      'dcs': datacenters.map((dc) => dc.toJson()).toList(),
    };
    final generatedId = 'crossgram-${_hashPrefix(jsonEncode(canonical), 16)}';
    final id = decoded.containsKey('id')
        ? _requiredString(decoded['id'], 'id')
        : generatedId;
    return CrossgramServerConfiguration(
      id: id,
      name: name,
      enableSpecialConfig: special,
      host: host,
      port: port,
      rsaKey: rsaKey,
      datacenters: List.unmodifiable(datacenters),
    );
  }

  String serialize() => jsonEncode(<String, dynamic>{
    'id': id,
    'name': name,
    'enable_special_config': enableSpecialConfig,
    'host': host,
    'port': port,
    'rsa_key': rsaKey,
    'dcs': datacenters.map((dc) => dc.toJson()).toList(),
  });

  static String _requiredString(dynamic value, String field) {
    if (value is! String || value.trim().isEmpty) {
      throw FormatException('$field must be a non-empty string.');
    }
    return value.trim();
  }

  static String _requiredIp(dynamic value, String field) {
    final result = _requiredString(value, field);
    if (InternetAddress.tryParse(result) == null) {
      throw FormatException('$field must be an IPv4 or IPv6 address.');
    }
    return result;
  }

  static int _requiredPort(dynamic value, String field) {
    if (value is! int || value < 1 || value > 65535) {
      throw FormatException('$field must be an integer between 1 and 65535.');
    }
    return value;
  }

  static String _hashPrefix(String value, int length) =>
      sha256.convert(utf8.encode(value)).toString().substring(0, length);
}

class CrossgramServerConfigurationStore {
  static String _key(int slot) => 'mithka.crossgram.server.$slot';

  static String loadRaw(SharedPreferences preferences, int slot) =>
      preferences.getString(_key(slot)) ?? '';

  static CrossgramServerConfiguration? load(
    SharedPreferences preferences,
    int slot,
  ) {
    final raw = loadRaw(preferences, slot);
    return raw.trim().isEmpty ? null : CrossgramServerConfiguration.parse(raw);
  }

  static Future<void> save(
    SharedPreferences preferences,
    int slot,
    CrossgramServerConfiguration configuration,
  ) async {
    await preferences.setString(_key(slot), configuration.serialize());
  }

  static Future<void> clear(SharedPreferences preferences, int slot) async {
    await preferences.remove(_key(slot));
  }

  static String databaseDirectory(
    String supportDirectory,
    int slot,
    CrossgramServerConfiguration? configuration,
  ) {
    final base = joinCrossgramPath(supportDirectory, 'tdlib');
    final official = slot == 0
        ? base
        : joinCrossgramPath(base, 'account-$slot');
    return configuration == null
        ? official
        : joinCrossgramPath(
            joinCrossgramPath(official, 'crossgram'),
            configuration.databaseNamespace,
          );
  }
}

String joinCrossgramPath(String parent, String child) =>
    '$parent${Platform.pathSeparator}$child';

Map<String, dynamic> crossgramTdlibOptionRequest(
  CrossgramServerConfiguration? configuration,
) => <String, dynamic>{
  '@type': 'setOption',
  'name': crossgramTdlibOptionName,
  'value': configuration == null
      ? <String, dynamic>{'@type': 'optionValueEmpty'}
      : <String, dynamic>{
          '@type': 'optionValueString',
          'value': configuration.serialize(),
        },
};
