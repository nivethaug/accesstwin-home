[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][ValidatePattern('^https://[a-zA-Z0-9.-]+$')][string]$PublicOrigin,
  [ValidatePattern('^$|^https://[a-zA-Z0-9.-]+$')][string]$SecondaryOrigin='',
  [Parameter(Mandatory=$true)][string]$CredentialPath,
  [string]$Profile='accesstwin'
)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Resolve-Path (Join-Path $PSScriptRoot '..'))
$env:PATH="$env:NVM_HOME\v22.21.1;$env:PATH"
if ((node --version) -ne 'v22.21.1') { throw 'Node 22.21.1 required.' }
$options=@('--profile',$Profile,'--region','us-east-1','--no-cli-pager')
$identity=aws sts get-caller-identity @options --query Arn --output text
if ($LASTEXITCODE -ne 0 -or $identity -match ':root$') { throw 'AWS non-root session required.' }
$key=(Resolve-Path -LiteralPath $CredentialPath).Path
if ($key.StartsWith((Get-Location).Path,[StringComparison]::OrdinalIgnoreCase)) { throw 'Credential must remain outside the repository.' }
node copilot-cloud/build.mjs
if ($LASTEXITCODE -ne 0) { throw 'Lambda build failed.' }
Compress-Archive -LiteralPath proof/copilot-lambda/index.mjs -DestinationPath proof/copilot-lambda/function.zip -Force
aws cloudformation deploy --template-file copilot-cloud/template.yaml --stack-name accesstwin-copilot --parameter-overrides "PublicOrigin=$PublicOrigin" "SecondaryOrigin=$SecondaryOrigin" --capabilities CAPABILITY_NAMED_IAM @options
if ($LASTEXITCODE -ne 0) { throw 'Stack deploy failed.' }
# The secret value is streamed by the AWS CLI from the existing private file. Never output or copy it.
aws secretsmanager put-secret-value --secret-id accesstwin-copilot-vertex --secret-string "file://$key" --query ARN --output text @options
if ($LASTEXITCODE -ne 0) { throw 'Credential storage failed.' }
aws lambda update-function-code --function-name accesstwin-copilot --zip-file fileb://proof/copilot-lambda/function.zip --query LastUpdateStatus --output text @options
if ($LASTEXITCODE -ne 0) { throw 'Lambda code upload failed.' }
aws lambda wait function-updated --function-name accesstwin-copilot @options
if ($LASTEXITCODE -ne 0) { throw 'Lambda update did not complete.' }
aws cloudformation describe-stacks --stack-name accesstwin-copilot --query "Stacks[0].Outputs[?OutputKey=='Endpoint'].OutputValue | [0]" --output text @options
