#!/bin/sh
# Close-ups of the head (front, 3/4, side) for face work: ./heads.sh out.png
set -e
T=$(mktemp -d)
for v in "front:[0,1.71,1.4]" "q:[0.95,1.76,1.0]" "side:[1.4,1.71,0.02]"; do
  n=${v%%:*}; p=${v#*:}
  node shot.js biceps-curl $T/$n.png "&frame=0&w=320&h=360&style=shade&dpr=2&cam={\"position\":$p,\"target\":[0,1.7,0.01],\"fov\":13}" | grep -v "GPU stall" || true
done
montage $T/front.png $T/q.png $T/side.png -tile 3x -geometry +6+6 -background white "$1"
