import 'package:args/command_runner.dart';
import 'package:dispose_scope/dispose_scope.dart';
import 'package:file/memory.dart';
import 'package:mocktail/mocktail.dart';
import 'package:patrol_cli/src/commands/test.dart';
import 'package:patrol_cli/src/pubspec_reader.dart';
import 'package:patrol_cli/src/runner/flutter_command.dart';
import 'package:patrol_cli/src/web/web_test_backend.dart';
import 'package:test/test.dart';

import '../src/fixtures.dart';
import '../src/mocks.dart';
import '../src/web_project.dart';

void main() {
  setUpAll(() => registerFallbackValue(const FlutterCommand('flutter')));

  group('patrol test --web-url', () {
    late FakeWebProcessManager processManager;
    late MockTestBundler testBundler;
    late MockLogger logger;
    late TestCommand command;

    setUp(() {
      processManager = FakeWebProcessManager();
      testBundler = MockTestBundler();
      logger = MockLogger();

      final deviceFinder = MockDeviceFinder();
      final testFinderFactory = MockTestFinderFactory();
      final testFinder = MockTestFinder();
      final dartDefinesReader = MockDartDefinesReader();
      final pubspecReader = MockPubspecReader();
      when(
        () => deviceFinder.find(
          any(),
          flutterCommand: any(named: 'flutterCommand'),
        ),
      ).thenAnswer((_) async => [androidDevice]);
      when(() => testFinderFactory.create(any())).thenReturn(testFinder);
      when(
        () => testFinder.findAllTests(
          excludes: any(named: 'excludes'),
          testFileSuffix: any(named: 'testFileSuffix'),
        ),
      ).thenReturn(['patrol_test/app_test.dart']);
      when(
        () => testBundler.getBundledTestFile(any(), web: any(named: 'web')),
      ).thenReturn(MemoryFileSystem().file('test_bundle.dart'));
      when(dartDefinesReader.fromFile).thenReturn({});
      when(
        () => dartDefinesReader.fromCli(args: any(named: 'args')),
      ).thenReturn({});
      when(
        () => dartDefinesReader.extractDartDefineConfigJsonMap(any()),
      ).thenReturn({});
      when(
        pubspecReader.read,
      ).thenReturn(PatrolPubspecConfig.empty(flutterPackageName: 'test_app'));

      command = TestCommand(
        deviceFinder: deviceFinder,
        testFinderFactory: testFinderFactory,
        testBundler: testBundler,
        dartDefinesReader: dartDefinesReader,
        compatibilityChecker: MockCompatibilityChecker(),
        pubspecReader: pubspecReader,
        androidTestBackend: MockAndroidTestBackend(),
        iosTestBackend: MockIOSTestBackend(),
        macOSTestBackend: MockMacOSTestBackend(),
        webTestBackend: WebTestBackend(
          processManager: processManager,
          parentDisposeScope: DisposeScope(),
          logger: logger,
        ),
        coverageTool: MockCoverageTool(),
        webCoverageTool: MockWebCoverageTool(),
        analytics: MockAnalytics(),
        logger: logger,
      );
    });

    Future<int?> runCommand(List<String> args, {bool installed = true}) =>
        runInWebProject(
          () =>
              (CommandRunner<int>('test', 'Test runner')
                    ..argParser.addOption('flutter-command')
                    ..addCommand(command))
                  .run(['test', ...args]),
          installed: installed,
        );

    void expectError(String message) =>
        verify(() => logger.err(any(that: contains(message)))).called(1);

    test('runs Playwright only, with one worker per URL', () async {
      final exitCode = await runCommand([
        '--device=chrome',
        '--web-url',
        'http://a:1,http://b:2',
      ]);

      expect(exitCode, 0);
      expect(processManager.commands, [
        ['npx', 'playwright', 'test', 'tests/test.spec.ts'],
      ]);
      expect(
        processManager.environment,
        allOf(
          containsPair('PATROL_WEB_URLS', 'http://a:1,http://b:2'),
          containsPair('BASE_URL', 'http://a:1'),
          containsPair('PATROL_WEB_WORKERS', '2'),
        ),
      );
      verifyNever(
        () => testBundler.createTestBundle(
          any(),
          any(),
          any(),
          any(),
          web: any(named: 'web'),
        ),
      );
    });

    test('the tags are selected by the runner', () async {
      await runCommand([
        '--device=chrome',
        '--web-url=http://a:1',
        '--tags=a && b',
        '--exclude-tags=c',
      ]);

      expect(
        processManager.environment,
        allOf(
          containsPair('PATROL_WEB_TAGS', 'a && b'),
          containsPair('PATROL_WEB_EXCLUDE_TAGS', 'c'),
        ),
      );
    });

    test('fewer workers than URLs are kept', () async {
      await runCommand([
        '--device=chrome',
        '--web-url=http://a:1,http://b:2',
        '--web-workers=1',
      ]);

      expect(
        processManager.environment,
        containsPair('PATROL_WEB_WORKERS', '1'),
      );
    });

    test('more workers than URLs are rejected', () async {
      final exitCode = await runCommand([
        '--device=chrome',
        '--web-url=http://a:1',
        '--web-workers=2',
      ]);

      expect(exitCode, 1);
      expectError('--web-url');
      expect(processManager.commands, isEmpty);
    });

    test('a device that is not web is rejected', () async {
      final exitCode = await runCommand([
        '--device=emulator-5554',
        '--web-url=http://a:1',
      ]);

      expect(exitCode, 1);
      expectError('--web-url');
      expect(processManager.commands, isEmpty);
    });

    for (final url in ['localhost:8080', 'ftp://a', 'http://', '']) {
      test('the invalid URL "$url" is rejected', () async {
        final exitCode = await runCommand([
          '--device=chrome',
          '--web-url=http://a:1,$url',
        ]);

        expect(exitCode, 1);
        expectError('--web-url');
        expect(processManager.commands, isEmpty);
      });
    }

    test('a web runner that is not installed is explained', () async {
      final exitCode = await runCommand([
        '--device=chrome',
        '--web-url=http://a:1',
      ], installed: false);

      expect(exitCode, 1);
      expectError('patrol build web');
      expect(processManager.commands, isEmpty);
    });
  });
}
