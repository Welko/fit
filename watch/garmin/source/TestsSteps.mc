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
    return true;
}
