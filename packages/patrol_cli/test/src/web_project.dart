import 'dart:convert';
import 'dart:io';

import 'package:mocktail/mocktail.dart';
import 'package:process/process.dart';
import 'package:test/test.dart';

/// Runs [body] in a temporary project whose `patrol` dependency has a
/// `web_runner`, with its node packages installed unless [installed] is false.
Future<T> runInWebProject<T>(
  Future<T> Function() body, {
  bool installed = true,
}) {
  final root = Directory.systemTemp.createTempSync('patrol_web_project');
  addTearDown(() => root.deleteSync(recursive: true));

  final files = {
    'project/.dart_tool/package_config.json': jsonEncode({
      'configVersion': 2,
      'packages': [
        {'name': 'patrol', 'rootUri': '../../patrol', 'packageUri': 'lib/'},
      ],
    }),
    for (final file in [
      'package.json',
      'playwright.config.ts',
      'tests/test.spec.ts',
      'tests/develop.ts',
      if (installed) 'node_modules/playwright/package.json',
    ])
      'patrol/web_runner/$file': '',
  };
  for (final MapEntry(key: path, value: contents) in files.entries) {
    File('${root.path}/$path')
      ..createSync(recursive: true)
      ..writeAsStringSync(contents);
  }

  return IOOverrides.runZoned(
    body,
    getCurrentDirectory: () => Directory('${root.path}/project'),
  );
}

/// Records the commands and lets every process succeed. The Playwright process
/// prints [playwrightOutput] and exits with [playwrightExitCode].
class FakeWebProcessManager extends Fake implements ProcessManager {
  List<String> playwrightOutput = [];
  int playwrightExitCode = 0;

  /// The commands that were run, in order.
  final commands = <List<String>>[];

  /// The environment of the last started process.
  Map<String, String> environment = {};

  @override
  Future<ProcessResult> run(
    List<Object> command, {
    String? workingDirectory,
    Map<String, String>? environment,
    bool includeParentEnvironment = true,
    bool runInShell = false,
    Encoding? stdoutEncoding = systemEncoding,
    Encoding? stderrEncoding = systemEncoding,
  }) async {
    commands.add(command.cast());
    return ProcessResult(0, 0, '', '');
  }

  @override
  Future<Process> start(
    List<Object> command, {
    String? workingDirectory,
    Map<String, String>? environment,
    bool includeParentEnvironment = true,
    bool runInShell = false,
    ProcessStartMode mode = ProcessStartMode.normal,
  }) async {
    commands.add(command.cast());
    this.environment = environment ?? {};
    return _FakeProcess(playwrightOutput, playwrightExitCode);
  }
}

class _FakeProcess extends Fake implements Process {
  _FakeProcess(List<String> output, int exitCode)
    : stdout = Stream.value(utf8.encode(output.map((l) => '$l\n').join())),
      exitCode = Future.delayed(
        const Duration(milliseconds: 50),
        () => exitCode,
      );

  @override
  final Stream<List<int>> stdout;

  @override
  final Stream<List<int>> stderr = const Stream.empty();

  @override
  final Future<int> exitCode;

  @override
  bool kill([ProcessSignal signal = ProcessSignal.sigterm]) => true;
}
