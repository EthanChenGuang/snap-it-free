#!/bin/bash
# usage: sbq.sh ro|rw file.sql
P=database/query; [ "$1" = ro ] && P=database/query/read-only
jq -Rs '{query:.}' "$2" | curl -sS -m 50 -X POST -H 'Content-Type: application/json' --data-binary @- -w '\nHTTP %{http_code}\n' https://api.supabase.com/v1/projects/wnerhajyjjmrtsdmdpzu/$P
