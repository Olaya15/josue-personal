import { db, recoveryAuth } from './client.js';
import { $ } from './ui.js';

const invalidLink = 'Este enlace ya venció o no es válido. Solicita uno nuevo.';
const confirmation = 'Si el correo está registrado, recibirás un enlace. Revisa también la carpeta de spam.';
const waitMessage = 'Espera unos minutos antes de solicitar otro enlace.';

function show(id) {
  for (const section of ['loginForm', 'recoveryForm', 'checkingLink', 'resetForm']) {
    $(section).hidden = section !== id;
  }
}

function requestLink(message = '') {
  $('loginError').textContent = '';
  $('loginStatus').textContent = '';
  $('password').value = '';
  $('password').type = 'password';
  $('reveal').setAttribute('aria-label', 'Mostrar contraseña');
  $('recoveryEmail').value = $('email').value.trim();
  $('recoveryStatus').textContent = '';
  $('recoveryError').textContent = message;
  show('recoveryForm');
  $('recoveryEmail').focus();
}

async function sendLink(e) {
  e.preventDefault();
  if ($('sendRecovery').disabled) return;
  $('sendRecovery').disabled = true;
  $('backToLogin').disabled = true;
  $('recoveryStatus').textContent = 'Enviando solicitud…';
  $('recoveryError').textContent = '';
  let cooldown = false;
  try {
    const { error } = await db.auth.resetPasswordForEmail($('recoveryEmail').value.trim(), {
      redirectTo: new URL('./', location.href).href,
    });
    if (error && error.code !== 'user_not_found') throw error;
    $('recoveryStatus').textContent = confirmation;
    cooldown = true;
  } catch (err) {
    $('recoveryStatus').textContent = '';
    cooldown = err.status === 429;
    $('recoveryError').textContent = cooldown ? waitMessage :
      'No se pudo solicitar el enlace. Revisa tu conexión y vuelve a intentarlo.';
  } finally {
    $('backToLogin').disabled = false;
    if (cooldown) {
      $('sendRecovery').textContent = 'Reenviar en un minuto';
      setTimeout(() => {
        $('sendRecovery').textContent = 'Reenviar enlace';
        $('sendRecovery').disabled = false;
      }, 60000);
    } else {
      $('sendRecovery').disabled = false;
    }
  }
}

function hasCallback() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  return [hash, query].some(params =>
    params.get('type') === 'recovery' || params.has('error') || params.has('error_code') ||
    params.has('error_description') || params.has('access_token'));
}

// Solo se conecta la sesión normal después de salir del flujo del correo.
// La sesión temporal se mantiene en memoria y el SDK valida el enlace con Supabase.
export async function setupRecovery(connectLogin) {
  let auth;
  let connected = false;
  function login(message = '') {
    $('resetForm').reset();
    $('recoveryForm').reset();
    show('loginForm');
    $('loginStatus').textContent = message;
    if (!connected) {
      connected = true;
      connectLogin();
    }
  }

  async function endRecovery() {
    const temporary = auth;
    auth = null;
    $('resetForm').reset();
    // Si falla la revocación remota, descartar igualmente el cliente temporal.
    await temporary.signOut({ scope: 'local' }).catch(() => {});
  }

  $('forgotPassword').onclick = () => requestLink();
  $('recoveryForm').onsubmit = sendLink;
  $('backToLogin').onclick = () => {
    const email = $('recoveryEmail').value.trim();
    login();
    $('email').value = email;
    $('email').focus();
  };

  if (!hasCallback()) return login();
  const expired = [location.hash.slice(1), location.search].some(
    (part) => new URLSearchParams(part).get('error_code') === 'otp_expired',
  );
  show('checkingLink');
  auth = recoveryAuth();
  const { data, error } = await auth.getSession();
  if (error || !data.session) {
    auth = null;
    return requestLink(expired ? invalidLink :
      'No pudimos verificar el enlace. Comprueba tu conexión o solicita uno nuevo.');
  }

  $('cancelReset').onclick = async () => {
    if (!auth) return;
    $('savePassword').disabled = true;
    await endRecovery();
    login();
  };
  $('resetForm').onsubmit = async (e) => {
    e.preventDefault();
    if (!auth || $('savePassword').disabled) return;
    const warning = $('resetError');
    if ($('newPassword').value !== $('confirmPassword').value) {
      warning.textContent = 'Las contraseñas no coinciden.';
      $('confirmPassword').focus();
      return;
    }
    warning.textContent = '';
    $('savePassword').disabled = true;
    $('cancelReset').disabled = true;
    try {
      const { error } = await auth.updateUser({ password: $('newPassword').value });
      if (error) throw error;
      await endRecovery();
      login('Contraseña actualizada. Inicia sesión con tu nueva contraseña.');
    } catch (err) {
      if ([401, 403].includes(err.status) || ['session_not_found', 'session_expired', 'bad_jwt'].includes(err.code)) {
        await endRecovery();
        requestLink(invalidLink);
      } else {
        warning.textContent = {
          same_password: 'Elige una contraseña distinta de la anterior.',
          weak_password: 'Elige una contraseña más segura. Combina letras, números y símbolos.',
          over_request_rate_limit: 'Espera unos minutos antes de volver a intentarlo.',
        }[err.code] || 'No se pudo guardar la contraseña. Revisa tu conexión e inténtalo de nuevo.';
      }
    } finally {
      $('savePassword').disabled = false;
      $('cancelReset').disabled = false;
    }
  };
  show('resetForm');
  $('newPassword').focus();
}
