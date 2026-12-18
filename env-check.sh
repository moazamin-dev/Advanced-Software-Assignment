#!/usr/bin/env bash
export FOO=bar
echo "bash foo=$FOO"
printenv FOO
/mnt/c/nvm4w/nodejs/node.exe -e "console.log('node foo='+process.env.FOO)"
/mnt/c/nvm4w/nodejs/node.exe -e "console.log(JSON.stringify(process.env).includes('FOO'))"
