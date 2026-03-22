{{/*
Expand the name of the chart.
*/}}
{{- define "tcl.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
*/}}
{{- define "tcl.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "tcl.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels used by all resources.
*/}}
{{- define "tcl.labels" -}}
helm.sh/chart: {{ include "tcl.chart" . }}
{{ include "tcl.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels used to match Pods and Services.
*/}}
{{- define "tcl.selectorLabels" -}}
app.kubernetes.io/name: {{ include "tcl.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Create the name of the service account to use.
*/}}
{{- define "tcl.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "tcl.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Return the image registry (with trailing slash if set).
*/}}
{{- define "tcl.imageRegistry" -}}
{{- if .Values.global.imageRegistry }}
{{- printf "%s/" .Values.global.imageRegistry }}
{{- end }}
{{- end }}

{{/*
Build full image name for TCL services.
Arguments: imageRegistry context, imageName, imageTag, pullPolicy
Example: {{ include "tcl.image" (dict "registry" .Values.global.imageRegistry "name" "tcl-gateway" "tag" .Values.app.image.tag "pullPolicy" .Values.app.image.pullPolicy) }}
*/}}
{{- define "tcl.image" -}}
{{- $registry := .registry | default "" }}
{{- $name := .name | required "image name required" }}
{{- $tag := .tag | default "latest" }}
{{- if $registry }}
{{- printf "%s/%s:%s" $registry $name $tag }}
{{- else }}
{{- printf "%s:%s" $name $tag }}
{{- end }}
{{- end }}

{{/*
Build PostgreSQL connection string for a layer.
Arguments: context, layerKey (l1, l2, ..., l6), layerConfig
Example: {{ include "tcl.dbUrl" (dict "context" . "layerKey" "l1" "layer" .Values.layers.l1) }}
*/}}
{{- define "tcl.dbUrl" -}}
{{- $context := .context }}
{{- $layerKey := .layerKey }}
{{- $layer := .layer }}
{{- $user := $context.Values.secrets.dbUser }}
{{- $password := $context.Values.secrets.dbPassword }}
{{- $host := printf "postgres-%s" $layerKey }}
{{- $port := 5432 }}
{{- $db := $layer.db.name }}
{{- printf "postgres://%s:%s@%s:%d/%s" $user $password $host $port $db }}
{{- end }}

{{/*
Return PostgreSQL image for a layer (timescale vs standard).
*/}}
{{- define "tcl.postgresImage" -}}
{{- $registry := include "tcl.imageRegistry" .context }}
{{- if .layer.db.timescale }}
{{- printf "%stimescale/timescaledb:latest-pg16" $registry }}
{{- else }}
{{- printf "%sposotgres:16-alpine" $registry }}
{{- end }}
{{- end }}

{{/*
Selector labels for a layer service (l1-l6).
*/}}
{{- define "tcl.layerSelectorLabels" -}}
app.kubernetes.io/name: {{ include "tcl.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
layer: {{ .layerKey }}
{{- end }}

{{/*
Selector labels for infrastructure components.
*/}}
{{- define "tcl.infraSelectorLabels" -}}
app.kubernetes.io/name: {{ include "tcl.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
component: {{ .component }}
{{- end }}
