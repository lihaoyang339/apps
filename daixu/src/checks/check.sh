#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p build/checks
javac -encoding UTF-8 -d build/checks app/src/main/java/studio/daixu/Logic.java app/src/main/java/studio/daixu/HardClip.java app/src/main/java/studio/daixu/History.java checks/RecoveryTest.java checks/HistoryTest.java checks/LogicTest.java checks/ClipTest.java checks/StreakTest.java
java -ea -cp build/checks studio.daixu.LogicTest
java -ea -cp build/checks studio.daixu.ClipTest
java -ea -cp build/checks studio.daixu.StreakTest
java -ea -cp build/checks studio.daixu.HistoryTest
java -ea -cp build/checks studio.daixu.RecoveryTest
