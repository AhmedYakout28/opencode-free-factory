$ErrorActionPreference = 'Stop'
# Intentional PS 5.1 bugs: uses bash '&&' and '2>/dev/null'
$nodeVer = (node --version 2>/dev/null) && Write-Output "NODE_OK:$nodeVer"
exit 0
