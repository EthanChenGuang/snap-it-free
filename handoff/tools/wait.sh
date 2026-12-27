#!/bin/bash
# waits up to ~55 s for the checks on $1
R=repos/EthanChenGuang/snap-it-free
for i in 1 2 3 4 5; do C=$(gh api "$R/commits/$1/check-runs?per_page=100" -q '.check_runs[]|[.name,.status,.conclusion]|@tsv' | grep -v duplicate-); N=$(echo "$C" | grep -c .); echo "$C" | grep -qv completed || { [ $N -ge 6 ] && break; }; sleep 11; done
echo "$C"; gh api $R/commits/$1/status -q .state
