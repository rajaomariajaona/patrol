// Identifier name is for JS interop only; its value is not significant in Dart.
// ignore_for_file: non_constant_identifier_names
import 'dart:js_interop';

@JS()
external JSString? get __patrol__tags;

@JS()
external JSString? get __patrol__excludeTags;

/// The selector of the tests to list, set by the web runner before the page
/// loads. Null when the run doesn't select any.
String? get runtimeTags => __patrol__tags?.toDart;

/// The selector of the tests not to list, set by the web runner before the
/// page loads. Null when the run doesn't exclude any.
String? get runtimeExcludeTags => __patrol__excludeTags?.toDart;
