import 'dart:io' show Platform;

import 'package:flutter_test/flutter_test.dart';
import 'package:mithka/settings/crossgram_server_config.dart';
import 'package:shared_preferences/shared_preferences.dart';

const rsaKey = '''-----BEGIN RSA PUBLIC KEY-----
MIIBCgKCAQEA6LszBcC1LGzyr992NzE0ieY+BSaOW622Aa9Bd4ZHLl+TuFQ4lo4g
5nKaMBwK/BIb9xUfg0Q29/2mgIR6Zr9krM7HjuIcCzFvDtr+L0GQjae9H0pRB2OO
62cECs5HKhT5DZ98K33vmWiLowc621dQuwKWSQKjWf50XYFw42h21P2KXUGyp2y/
+aEyZ+uVgLLQbRA1dEjSDZ2iGRy12Mk5gpYc397aYp438fsJoHIgJ2lgMv5h7WY9
t6N/byY9Nw9p21Og3AoXSL2q/2IJ1WRUhebgAdGVMlV1fkuOQoEzR7EdpqtQD9Cs
5+bfo3Nhmcyvk5ftB0WkJ9z6bNZ7yxrP8wIDAQAB
-----END RSA PUBLIC KEY-----''';

String configuration({String extra = ''}) =>
    '''{
  "name": "Local Crossgram",
  "enable_special_config": false,
  "host": "127.0.0.1",
  "port": 4430,
  "rsa_key": ${_jsonString(rsaKey)}$extra
}''';

String sharedVectorConfiguration() => configuration(
  extra:
      ',\n  "dcs": ['
      '{"id": 2, "ip": "127.0.0.2", "port": 8443}'
      ']',
);

String _jsonString(String value) =>
    '"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n')}"';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('normalizes datacenters and matches the shared stable vectors', () {
    final parsed = CrossgramServerConfiguration.parse(
      sharedVectorConfiguration(),
    );

    expect(parsed.id, 'crossgram-7d278243600017a2');
    expect(parsed.databaseNamespace, '347c7018a8b923139e47');
    expect(parsed.datacenters.map((dc) => dc.id), [1, 2, 3, 4, 5]);
    expect(parsed.datacenters.singleWhere((dc) => dc.id == 2).ip, '127.0.0.2');
    expect(
      CrossgramServerConfiguration.parse(parsed.serialize()).serialize(),
      parsed.serialize(),
    );
  });

  test('preserves explicit ids and emits TDLib option requests', () {
    final parsed = CrossgramServerConfiguration.parse(
      configuration(extra: ',\n  "id": "office-qq"'),
    );

    expect(parsed.id, 'office-qq');
    expect(crossgramTdlibOptionRequest(parsed), {
      '@type': 'setOption',
      'name': crossgramTdlibOptionName,
      'value': {'@type': 'optionValueString', 'value': parsed.serialize()},
    });
    expect(crossgramTdlibOptionRequest(null), {
      '@type': 'setOption',
      'name': crossgramTdlibOptionName,
      'value': {'@type': 'optionValueEmpty'},
    });
  });

  test('uses fallback API identity only for custom servers', () {
    final missingOfficial = resolveCrossgramTelegramApiIdentity(
      customApiEnabled: false,
      customApiId: 0,
      customApiHash: '',
      builtInApiId: 0,
      builtInApiHash: '',
      hasCustomServer: false,
    );
    expect(missingOfficial, isNull);

    final fallback = resolveCrossgramTelegramApiIdentity(
      customApiEnabled: false,
      customApiId: 0,
      customApiHash: '',
      builtInApiId: 0,
      builtInApiHash: '',
      hasCustomServer: true,
    );
    expect(fallback?.apiId, crossgramFallbackApiId);
    expect(fallback?.apiHash, crossgramFallbackApiHash);

    final builtIn = resolveCrossgramTelegramApiIdentity(
      customApiEnabled: false,
      customApiId: 0,
      customApiHash: '',
      builtInApiId: 123,
      builtInApiHash: 'built-in',
      hasCustomServer: true,
    );
    expect(builtIn?.apiId, 123);
    expect(builtIn?.apiHash, 'built-in');

    final custom = resolveCrossgramTelegramApiIdentity(
      customApiEnabled: true,
      customApiId: 456,
      customApiHash: ' custom ',
      builtInApiId: 123,
      builtInApiHash: 'built-in',
      hasCustomServer: true,
    );
    expect(custom?.apiId, 456);
    expect(custom?.apiHash, 'custom');
  });

  test(
    'stores configurations per slot and isolates custom databases',
    () async {
      final separator = Platform.pathSeparator;
      SharedPreferences.setMockInitialValues({});
      final preferences = await SharedPreferences.getInstance();
      final parsed = CrossgramServerConfiguration.parse(
        sharedVectorConfiguration(),
      );

      await CrossgramServerConfigurationStore.save(preferences, 3, parsed);
      expect(
        CrossgramServerConfigurationStore.load(preferences, 3)?.id,
        parsed.id,
      );
      expect(CrossgramServerConfigurationStore.load(preferences, 4), isNull);
      expect(
        CrossgramServerConfigurationStore.databaseDirectory('root', 0, null),
        'root${separator}tdlib',
      );
      expect(
        CrossgramServerConfigurationStore.databaseDirectory('root', 3, null),
        'root${separator}tdlib${separator}account-3',
      );
      expect(
        CrossgramServerConfigurationStore.databaseDirectory('root', 3, parsed),
        'root${separator}tdlib${separator}account-3${separator}crossgram${separator}347c7018a8b923139e47',
      );

      await CrossgramServerConfigurationStore.clear(preferences, 3);
      expect(CrossgramServerConfigurationStore.load(preferences, 3), isNull);
    },
  );

  test('rejects invalid endpoints, keys and duplicate datacenters', () {
    expect(
      () => CrossgramServerConfiguration.parse(
        configuration().replaceFirst('127.0.0.1', 'example.com'),
      ),
      throwsFormatException,
    );
    expect(
      () => CrossgramServerConfiguration.parse(
        configuration().replaceFirst('4430', '70000'),
      ),
      throwsFormatException,
    );
    expect(
      () => CrossgramServerConfiguration.parse(
        configuration().replaceFirst('-----BEGIN RSA PUBLIC KEY-----', 'bad'),
      ),
      throwsFormatException,
    );
    expect(
      () => CrossgramServerConfiguration.parse(
        configuration(
          extra:
              ',\n  "dcs": ['
              '{"id": 1, "ip": "127.0.0.1", "port": 443},'
              '{"id": 1, "ip": "127.0.0.2", "port": 443}'
              ']',
        ),
      ),
      throwsFormatException,
    );
  });
}
