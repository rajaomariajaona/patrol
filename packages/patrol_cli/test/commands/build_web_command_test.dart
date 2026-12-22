import 'package:args/command_runner.dart';
import 'package:dispose_scope/dispose_scope.dart';
import 'package:file/file.dart';
import 'package:file/memory.dart';
import 'package:mocktail/mocktail.dart';
import 'package:patrol_cli/src/commands/build_web.dart';
import 'package:patrol_cli/src/dart_defines_reader.dart';
import 'package:patrol_cli/src/pubspec_reader.dart';
import 'package:patrol_cli/src/test_bundler.dart';
import 'package:patrol_cli/src/web/web_test_backend.dart';
import 'package:test/test.dart';

import '../src/mocks.dart';
import '../src/web_project.dart';

void main() {
  group('BuildWebCommand', () {
    late Directory projectRoot;
    late FakeWebProcessManager processManager;
    late BuildWebCommand command;

    setUp(() {
      // Relative, so that the paths in the commands are too.
      projectRoot = MemoryFileSystem().directory('');
      processManager = FakeWebProcessManager();

      final logger = MockLogger();
      final testFinderFactory = MockTestFinderFactory();
      final testFinder = MockTestFinder();
      final pubspecReader = MockPubspecReader();
      when(() => testFinderFactory.create(any())).thenReturn(testFinder);
      when(
        () => testFinder.findAllTests(
          excludes: any(named: 'excludes'),
          testFileSuffix: any(named: 'testFileSuffix'),
        ),
      ).thenReturn(['patrol_test/app_test.dart']);
      when(
        pubspecReader.read,
      ).thenReturn(PatrolPubspecConfig.empty(flutterPackageName: 'test_app'));

      command = BuildWebCommand(
        testFinderFactory: testFinderFactory,
        testBundler: TestBundler(projectRoot: projectRoot, logger: logger),
        dartDefinesReader: DartDefinesReader(projectRoot: projectRoot),
        pubspecReader: pubspecReader,
        webTestBackend: WebTestBackend(
          processManager: processManager,
          parentDisposeScope: DisposeScope(),
          logger: logger,
        ),
        analytics: MockAnalytics(),
        logger: logger,
        compatibilityChecker: MockCompatibilityChecker(),
      );
    });

    Future<int?> runCommand(List<String> args) => runInWebProject(
      () =>
          (CommandRunner<int>('test', 'Test runner')
                ..argParser.addOption('flutter-command')
                ..addCommand(command))
              .run(['web', '--no-check-compatibility', ...args]),
    );

    test('builds the web bundle with the given options', () async {
      final exitCode = await runCommand([
        '--release',
        '--dart-define=E2E=true',
        '--web-output',
        'build/x',
        '--web-build-arg=--no-web-resources-cdn',
      ]);

      expect(exitCode, 0);
      expect(processManager.commands.first, [
        'flutter',
        'build',
        'web',
        '--target=test_bundle.dart',
        '--release',
        '--dart-define=E2E=true',
        // What Patrol itself needs in the app, as in `patrol test`.
        '--dart-define=INTEGRATION_TEST_SHOULD_REPORT_RESULTS_TO_NATIVE=false',
        '--dart-define=PATROL_TEST_LABEL_ENABLED=true',
        '--dart-define=PATROL_TEST_DIRECTORY=patrol_test',
        '--dart-define=PATROL_SCREENSHOT_ON_FAILURE=false',
        '--output=build/x',
        '--no-web-resources-cdn',
      ]);
      expect(projectRoot.childFile('test_bundle.dart').existsSync(), isTrue);
    });

    test('installs the node packages and the named browsers', () async {
      await runCommand([
        '--web-install-browser=chromium',
        '--web-install-browser=webkit',
      ]);

      expect(processManager.commands.skip(1), [
        ['npm', 'install'],
        ['npx', 'playwright', 'install', 'chromium', 'webkit'],
      ]);
    });

    test('installs no browser when none is named', () async {
      await runCommand([]);

      expect(processManager.commands.skip(1), [
        ['npm', 'install'],
      ]);
    });
  });
}
