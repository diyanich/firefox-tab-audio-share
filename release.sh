#!/bin/bash
# Единственный способ собрать версию для Mozilla: ./release.sh
# Собирает zip, проверяет именно его (линтер, состав, личные данные, работа и атаки в настоящем
# Firefox) и только если прошло всё, кладёт на рабочий стол. Около минуты.
set -euo pipefail
cd "$(dirname "$0")"
WEB_EXT="web-ext@10.10.0" # версия закреплена: сборка не должна меняться сама
NAME=tab-audio-share
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
fail() { echo "СТОП: $*" >&2; echo "Файл для Mozilla не создан." >&2; exit 1; }

[ -z "$(git status --porcelain)" ] || fail "есть незакоммиченные изменения"
VER=$(node -p 'require("./manifest.json").version')
LIVE=$(curl -fsS -m 20 "https://addons.mozilla.org/api/v5/addons/addon/$NAME/" | node -p 'JSON.parse(require("fs").readFileSync(0)).current_version.version') || fail "не узнал опубликованную версию"
node -e 'const [a,b]=process.argv.slice(1).map(v=>v.split(".").map(Number));for(let i=0;i<4;i++){const d=(a[i]||0)-(b[i]||0);if(d)process.exit(d>0?0:1)}process.exit(1)' "$VER" "$LIVE" || fail "версия $VER не новее опубликованной $LIVE"

npx --yes "$WEB_EXT" build --artifacts-dir "$T/out" --ignore-files '*.md' web-ext-artifacts test release.sh >"$T/build.log" 2>&1 || { cat "$T/build.log"; fail "сборка"; }
ZIP=$(ls "$T"/out/*.zip); mkdir "$T/ext"; unzip -q "$ZIP" -d "$T/ext"

# Состав: только известные файлы
EXTRA=$(cd "$T/ext" && find . -type f | sed 's#^\./##' | grep -vE '^(manifest\.json|(background|bridge|content|picker)\.js|picker\.(html|css)|LICENSE|icons/icon-[0-9]+\.png|_locales/[A-Za-z_]+/messages\.json)$' || true)
[ -z "$EXTRA" ] || fail "лишние файлы в сборке: $EXTRA"
# Личные данные, ключи, выполнение чужого кода, сеть
BAD=$(cd "$T/ext" && grep -rnIE '@(gmail|icloud|me|yahoo)\.|/Users/|BEGIN [A-Z ]*PRIVATE KEY|api[_-]?(key|secret)|\beval\(|new Function|innerHTML|insertAdjacentHTML|document\.write|\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts' . || true)
[ -z "$BAD" ] || fail "подозрительное в коде: $BAD"
# Метка сообщений = версия (см. PROTOCOL в content.js)
[ "$(grep -hoE 'PROTOCOL = "[0-9.]+"' "$T/ext/content.js" "$T/ext/bridge.js" | sort -u)" = "PROTOCOL = \"$VER\"" ] || fail "PROTOCOL в content.js и bridge.js не равен версии"
# Все надписи есть на всех языках
node -e 'const fs=require("fs"),d=process.argv[1]+"/_locales/",k=l=>Object.keys(JSON.parse(fs.readFileSync(d+l+"/messages.json"))).sort().join();for(const l of fs.readdirSync(d))if(k(l)!==k("en")){console.error(l);process.exit(1)}' "$T/ext" || fail "не хватает перевода"
# Новые права только осознанно: поправить и здесь
node -e 'const m=require(process.argv[1]);const got=JSON.stringify([m.permissions,m.host_permissions,m.optional_permissions||[],m.web_accessible_resources||[],m.externally_connectable||null,m.content_security_policy||null,m.browser_specific_settings.gecko.id]);const want=JSON.stringify([["tabs","storage","scripting"],["<all_urls>"],[],[],null,null,"tab-audio-share@chikad.chat"]);if(got!==want){console.error(got);process.exit(1)}' "$T/ext/manifest.json" || fail "изменились права или id"

echo "$NAME $VER (опубликована $LIVE): линтер и Firefox, около минуты…"
npx --yes "$WEB_EXT" lint --source-dir "$T/ext" >"$T/lint.txt" 2>&1 & P=("$!"); N=(lint)
for part in a b c d e f g h i security; do node test/firefox.mjs "$T/ext" $part >"$T/$part.txt" 2>&1 & P+=("$!"); N+=($part); done
( sleep 150; kill "${P[@]}" 2>/dev/null ) >/dev/null 2>&1 & DOG=$!
OK=1
for i in "${!P[@]}"; do wait "${P[$i]}" || { OK=0; echo "НЕ ПРОШЛО: ${N[$i]}"; }; done
kill $DOG 2>/dev/null || true
grep -hE '^(PASS|FAIL|HARNESS)' "$T"/{a,b,c,d,e,f,g,h,i,security}.txt | cut -c1-110 || true
[ $OK = 1 ] || { cat "$T/lint.txt"; fail "проверки"; }
grep -qE '^errors +0 *$' "$T/lint.txt" || { cat "$T/lint.txt"; fail "линтер"; }

cp "$ZIP" "$HOME/Desktop/"
echo "ГОТОВО: ~/Desktop/$(basename "$ZIP")"
