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
}
