// A preload for a child process under test (`node --import <this file> …`): the home
// folder the password database gives for this user becomes FAKE_ACCOUNT_HOME, so a test
// can stand a temp folder in for the real home without ever naming the real one.
// bin/chat-pair reads it (os.userInfo().homedir) to know the live admin socket whatever
// HOME says.
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';

const real = os.userInfo;
os.userInfo = (...args) => ({ ...real(...args), homedir: process.env.FAKE_ACCOUNT_HOME });
syncBuiltinESMExports();
