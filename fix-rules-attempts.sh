#!/bin/bash
sed -i 's/&& !incoming().diff(existing()).affectedKeys().hasAny(\['\''earnedMarks'\'', '\''percentage'\'', '\''passed'\'', '\''correctAnswers'\'', '\''wrongAnswers'\''\])//g' firestore.rules
