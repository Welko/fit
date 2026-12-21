import Toybox.Lang;
import Toybox.Test;

// Written by tests/rules/garmin.js from tests/rules/steps.json; do not edit.
// Values are x1000 (the watch counts grams).

(:test)
function testSharedSteps(logger as Test.Logger) as Boolean {
    Test.assertEqual(Steps.up(null, 1000), 1000);
    Test.assertEqual(Steps.up(8000, 1000), 9000);
    Test.assertEqual(Steps.down(8000, 1000), 7000);
    Test.assert(Steps.down(1000, 1000) == null);
    Test.assert(Steps.down(null, 1000) == null);
    Test.assertEqual(Steps.up(60000, 1250), 61250);
    Test.assertEqual(Steps.up(61000, 1250), 61250);
    Test.assertEqual(Steps.down(61000, 1250), 60000);
    Test.assert(Steps.down(1250, 1250) == null);
    Test.assertEqual(Steps.up(200, 100), 300);
    Test.assertEqual(Steps.up(83000, 15000), 90000);
    Test.assertEqual(Steps.down(83000, 15000), 75000);
    Test.assert(Steps.down(15000, 15000) == null);
    Test.assertEqual(Steps.up(45000, 5000), 50000);
    Test.assertEqual(Steps.kgUp(null), 1000);
    Test.assertEqual(Steps.kgUp(1000), 1250);
    Test.assertEqual(Steps.kgDown(1250), 1000);
    Test.assertEqual(Steps.kgUp(1250), 2000);
    Test.assertEqual(Steps.kgDown(2000), 1250);
    Test.assertEqual(Steps.kgUp(2000), 2500);
    Test.assertEqual(Steps.kgDown(2500), 2000);
    Test.assertEqual(Steps.kgUp(2500), 3000);
    Test.assertEqual(Steps.kgDown(3000), 2500);
    Test.assertEqual(Steps.kgUp(3000), 3750);
    Test.assertEqual(Steps.kgDown(3750), 3000);
    Test.assertEqual(Steps.kgUp(3750), 4000);
    Test.assertEqual(Steps.kgDown(4000), 3750);
    Test.assertEqual(Steps.kgUp(4000), 5000);
    Test.assertEqual(Steps.kgDown(5000), 4000);
    Test.assertEqual(Steps.kgUp(5000), 6000);
    Test.assertEqual(Steps.kgDown(6000), 5000);
    Test.assertEqual(Steps.kgUp(6000), 6250);
    Test.assertEqual(Steps.kgDown(6250), 6000);
    Test.assertEqual(Steps.kgUp(6250), 7000);
    Test.assertEqual(Steps.kgDown(7000), 6250);
    Test.assertEqual(Steps.kgUp(7000), 7500);
    Test.assertEqual(Steps.kgDown(7500), 7000);
    Test.assertEqual(Steps.kgUp(7500), 8000);
    Test.assertEqual(Steps.kgDown(8000), 7500);
    Test.assertEqual(Steps.kgUp(8000), 8750);
    Test.assertEqual(Steps.kgDown(8750), 8000);
    Test.assertEqual(Steps.kgUp(8750), 9000);
    Test.assertEqual(Steps.kgDown(9000), 8750);
    Test.assertEqual(Steps.kgUp(9000), 10000);
    Test.assertEqual(Steps.kgDown(10000), 9000);
    Test.assertEqual(Steps.kgUp(10000), 11000);
    Test.assertEqual(Steps.kgDown(11000), 10000);
    Test.assertEqual(Steps.kgUp(11000), 11250);
    Test.assertEqual(Steps.kgDown(11250), 11000);
    Test.assertEqual(Steps.kgUp(11250), 12000);
    Test.assertEqual(Steps.kgDown(12000), 11250);
    Test.assertEqual(Steps.kgUp(12000), 12500);
    Test.assertEqual(Steps.kgDown(12500), 12000);
    Test.assert(Steps.kgDown(1000) == null);
    Test.assertEqual(Steps.kgUp(60000), 61000);
    Test.assertEqual(Steps.kgUp(61250), 62000);
    Test.assertEqual(Steps.kgDown(61250), 61000);
    Test.assertEqual(Steps.kgUp(500), 1000);
    Test.assertEqual(Steps.kgDown(2200), 2000);
    Test.assertEqual(Steps.kgUp(2200), 2500);
    return true;
}
