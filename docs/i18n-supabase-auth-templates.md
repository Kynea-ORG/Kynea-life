# Plantillas i18n para Supabase Auth (Opción A — Go Templates)

Kynea guarda el idioma activo del usuario en `user_metadata.locale` (`es`, `en` o `pt`) durante el registro (`lib/auth/useSignupForm.ts`, `app/[locale]/registro/page.tsx`) y lo sincroniza al actualizar su preferencia (`lib/auth/actions.ts`).

En **Supabase Dashboard → Authentication → Email Templates**, pega los bloques siguientes. Todos usan `{{ if eq .Data.locale "en" }}...{{ else if eq .Data.locale "pt" }}...{{ else }}...{{ end }}` con fallback seguro a español (`es`).

---

## 1. Confirm signup (Confirmar correo / OTP)

**Subject:**
```text
{{ if eq .Data.locale "en" }}Confirm your email on Kynea{{ else if eq .Data.locale "pt" }}Confirme seu e-mail na Kynea{{ else }}Confirma tu correo en Kynea{{ end }}
```

**Body (HTML):**
```html
{{ if eq .Data.locale "en" }}
<h2>Welcome to Kynea</h2>
<p>Enter this verification code to confirm your account:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px;">{{ .Token }}</p>
<p>Or click the button below:</p>
<p><a href="{{ .ConfirmationURL }}">Confirm email</a></p>
<p>If you didn't create an account on Kynea, you can safely ignore this email.</p>
{{ else if eq .Data.locale "pt" }}
<h2>Boas-vindas à Kynea</h2>
<p>Digite este código de verificação para confirmar sua conta:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px;">{{ .Token }}</p>
<p>Ou clique no botão abaixo:</p>
<p><a href="{{ .ConfirmationURL }}">Confirmar e-mail</a></p>
<p>Se você não criou uma conta na Kynea, pode ignorar este e-mail com segurança.</p>
{{ else }}
<h2>Bienvenido a Kynea</h2>
<p>Ingresa este código de verificación para confirmar tu cuenta:</p>
<p style="font-size:28px;font-weight:700;letter-spacing:6px;">{{ .Token }}</p>
<p>O haz clic en el siguiente botón:</p>
<p><a href="{{ .ConfirmationURL }}">Confirmar correo</a></p>
<p>Si no creaste una cuenta en Kynea, puedes ignorar este mensaje.</p>
{{ end }}
```

---

## 2. Reset Password (Recuperar contraseña)

**Subject:**
```text
{{ if eq .Data.locale "en" }}Reset your Kynea password{{ else if eq .Data.locale "pt" }}Redefina sua senha na Kynea{{ else }}Restablece tu contraseña en Kynea{{ end }}
```

**Body (HTML):**
```html
{{ if eq .Data.locale "en" }}
<h2>Reset your password</h2>
<p>We received a request to reset your Kynea password. Click the link below to choose a new one:</p>
<p><a href="{{ .ConfirmationURL }}">Reset password</a></p>
<p>If you didn't request this change, you can safely ignore this email.</p>
{{ else if eq .Data.locale "pt" }}
<h2>Redefina sua senha</h2>
<p>Recebemos uma solicitação para redefinir sua senha na Kynea. Clique no link abaixo para criar uma nova:</p>
<p><a href="{{ .ConfirmationURL }}">Redefinir senha</a></p>
<p>Se você não solicitou esta alteração, pode ignorar este e-mail com segurança.</p>
{{ else }}
<h2>Restablece tu contraseña</h2>
<p>Recibimos una solicitud para cambiar tu contraseña en Kynea. Haz clic en el siguiente enlace para crear una nueva:</p>
<p><a href="{{ .ConfirmationURL }}">Restablecer contraseña</a></p>
<p>Si no solicitaste este cambio, puedes ignorar este mensaje.</p>
{{ end }}
```

---

## 3. Magic Link (Enlace de acceso)

**Subject:**
```text
{{ if eq .Data.locale "en" }}Your Kynea sign-in link{{ else if eq .Data.locale "pt" }}Seu link de acesso à Kynea{{ else }}Tu enlace de acceso a Kynea{{ end }}
```

**Body (HTML):**
```html
{{ if eq .Data.locale "en" }}
<h2>Sign in to Kynea</h2>
<p>Click the link below to sign in to your account:</p>
<p><a href="{{ .ConfirmationURL }}">Sign in</a></p>
{{ else if eq .Data.locale "pt" }}
<h2>Entrar na Kynea</h2>
<p>Clique no link abaixo para entrar na sua conta:</p>
<p><a href="{{ .ConfirmationURL }}">Entrar</a></p>
{{ else }}
<h2>Inicia sesión en Kynea</h2>
<p>Haz clic en el siguiente enlace para ingresar a tu cuenta:</p>
<p><a href="{{ .ConfirmationURL }}">Iniciar sesión</a></p>
{{ end }}
```

---

## 4. Change Email Address (Cambio de correo)

**Subject:**
```text
{{ if eq .Data.locale "en" }}Confirm your new email on Kynea{{ else if eq .Data.locale "pt" }}Confirme seu novo e-mail na Kynea{{ else }}Confirma tu nuevo correo en Kynea{{ end }}
```

**Body (HTML):**
```html
{{ if eq .Data.locale "en" }}
<h2>Confirm your new email</h2>
<p>Click the link below to confirm updating your email from {{ .Email }} to {{ .NewEmail }}:</p>
<p><a href="{{ .ConfirmationURL }}">Confirm email change</a></p>
{{ else if eq .Data.locale "pt" }}
<h2>Confirme seu novo e-mail</h2>
<p>Clique no link abaixo para confirmar a alteração do seu e-mail de {{ .Email }} para {{ .NewEmail }}:</p>
<p><a href="{{ .ConfirmationURL }}">Confirmar alteração de e-mail</a></p>
{{ else }}
<h2>Confirma tu nuevo correo</h2>
<p>Haz clic en el siguiente enlace para confirmar el cambio de tu correo de {{ .Email }} a {{ .NewEmail }}:</p>
<p><a href="{{ .ConfirmationURL }}">Confirmar cambio de correo</a></p>
{{ end }}
```

---

## Notas de aplicación

- Aplicar en ambos proyectos de Supabase: **`kynea-dev`** y **`kynea-prod`**.
- Las cuentas existentes sin `user_metadata.locale` caen automáticamente en el bloque `{{ else }}` (español).
