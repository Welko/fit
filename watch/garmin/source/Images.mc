import Toybox.Lang;
import Toybox.WatchUi;

// Exercise photos, downloaded through the phone once they are available (after login).
// Until then, and for exercises without a photo, tiles show initials.
module Images {
    var byExercise as Dictionary = {};

    function get(exerciseId) as WatchUi.BitmapResource or Null {
        return byExercise[exerciseId];
    }
}
