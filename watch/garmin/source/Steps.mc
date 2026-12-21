import Toybox.Lang;

// Stepping a number up or down: the same rules as the phone and the watch page
// (js/steps.js). Values are whole numbers in the app's units (reps, seconds,
// grams); null is an empty field.
// - Up: the next multiple of the step above the value; down: the next below.
// - Reaching 0 or less clears the value (null).
// The examples in tests/rules/steps.json are checked in TestsSteps.mc, which
// tests/rules/garmin.js writes from them.
module Steps {
    function up(value as Number or Null, step as Number) as Number {
        var v = value == null ? 0 : value;
        return (v / step + 1) * step;
    }

    function down(value as Number or Null, step as Number) as Number or Null {
        var v = value == null ? 0 : value;
        var next = ((v + step - 1) / step - 1) * step;
        return next > 0 ? next : null;
    }

    // Kilograms, in grams: + and − go through every weight that is a whole
    // kilo or a multiple of 1.25 kg (1, 1.25, 2, 2.5, 3, 3.75, 4, 5, …), as
    // kgUp / kgDown in js/steps.js. All stops are on quarter kilos (250 g).
    function isKgStop(g as Number) as Boolean {
        return g % 1000 == 0 || g % 1250 == 0;
    }

    function kgUp(g as Number or Null) as Number {
        var v = ((g == null ? 0 : g) / 250 + 1) * 250;
        while (!isKgStop(v)) { v += 250; }
        return v;
    }

    function kgDown(g as Number or Null) as Number or Null {
        var x = g == null ? 0 : g;
        var v = ((x + 249) / 250 - 1) * 250;
        while (v > 0 && !isKgStop(v)) { v -= 250; }
        return v > 0 ? v : null;
    }
}
