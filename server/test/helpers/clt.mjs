// The Command Line Tools' own git and python3, named directly, for tests that run them
// (board 26f83e22, Vision 12-16). /usr/bin/git, /usr/bin/python3 and the others named in
// XCRUN_SHIMS are xcrun's shims: each run looks the real tool up and writes the answer to
// a per-user cache (xcrun_db) that nothing trims. With xcrun_nocache=1 the shim skips the
// cache read but still writes, about 250 bytes on every run (measured 12-16), so a test
// that runs the shim dozens of times outside the sandbox grows that cache each time.
// The binaries below go through no xcrun at all. A host without the Command Line Tools
// skips the tests that need them.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { CLT_BIN } from '../../lib/claude-env.mjs';
import { PYTHON } from '../../lib/program-check.mjs';

export const GIT = join(CLT_BIN, 'git');
export { PYTHON };

// The /usr/bin names that were xcrun's shims on the mini (macOS 27.2, Command Line Tools
// only, 12-16): every /usr/bin file the same size as /usr/bin/git. No test may start one.
// xcrunShims() adds any found that way on this host, so a shim a later macOS adds is
// covered without editing this list.
export const XCRUN_SHIMS = Object.freeze([
  'DeRez', 'GetFileInfo', 'ResMerger', 'Rez', 'SetFile', 'SplitForks', 'ar', 'as', 'asa', 'bison', 'bm4',
  'c++', 'c++filt', 'c89', 'c99', 'cc', 'clang', 'clang++', 'clangd', 'cmpdylib', 'codesign_allocate', 'cpp',
  'ctags', 'ctf_insert', 'dsymutil', 'dwarfdump', 'dyld_info', 'flex', 'flex++', 'g++', 'gatherheaderdoc',
  'gcc', 'gcov', 'git', 'git-receive-pack', 'git-shell', 'git-upload-archive', 'git-upload-pack', 'gm4',
  'gnumake', 'gperf', 'hdxml2manxml', 'headerdoc2html', 'indent', 'install_name_tool', 'ld', 'lex', 'libtool',
  'lipo', 'lldb', 'llvm-g++', 'llvm-gcc', 'lorder', 'm4', 'make', 'mig', 'nm', 'nmedit', 'objdump', 'otool',
  'pagestuff', 'pip3', 'python3', 'ranlib', 'resolveLinks', 'rpcgen', 'segedit', 'size', 'sourcekit-lsp',
  'strings', 'strip', 'swift', 'swiftc', 'unifdef', 'unifdefall', 'vtool', 'xml2man', 'yacc'
]);

// The shims are one program under many names, so where /usr/bin/git is one, every
// /usr/bin file of its size is one too.
export function shimsBySize(dir = '/usr/bin') {
  let size;
  try { size = statSync(join(dir, 'git')).size; } catch { return []; }
  return readdirSync(dir).filter(name => {
    try { const s = statSync(join(dir, name)); return s.isFile() && s.size === size; } catch { return false; }
  });
}

export const xcrunShims = () => [...new Set([...XCRUN_SHIMS, ...shimsBySize()])].sort();
