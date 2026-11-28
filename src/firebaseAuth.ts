import type { Auth } from 'firebase/auth';

/**
 * Login pelo Firebase Authentication (modo de acesso 'firebase' do servidor).
 *
 * A configuração vem das variáveis do Vite (`.env.local`):
 *   VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID
 *   VITE_FIREBASE_AUTH_EMULATOR=http://127.0.0.1:9099  (só para testar no emulador local)
 *
 * O SDK é importado sob demanda: no modo de senha ele nem chega a ser baixado.
 */
let authPronto: Promise<Auth> | null = null;

function obterAuth(): Promise<Auth> {
  if (!authPronto) {
    authPronto = (async () => {
      const { initializeApp } = await import('firebase/app');
      const { connectAuthEmulator, getAuth } = await import('firebase/auth');
      const env = import.meta.env;
      const emulador = env.VITE_FIREBASE_AUTH_EMULATOR as string | undefined;
      const app = initializeApp({
        apiKey: (env.VITE_FIREBASE_API_KEY as string | undefined) ?? (emulador ? 'emulador' : ''),
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
        projectId: env.VITE_FIREBASE_PROJECT_ID as string | undefined,
      });
      const auth = getAuth(app);
      if (emulador) connectAuthEmulator(auth, emulador, { disableWarnings: true });
      return auth;
    })();
  }
  return authPronto;
}

const MENSAGENS: Record<string, string> = {
  'auth/invalid-credential': 'E-mail ou senha incorretos.',
  'auth/invalid-email': 'E-mail inválido.',
  'auth/user-disabled': 'Esta conta foi desativada.',
  'auth/too-many-requests': 'Muitas tentativas — espere alguns minutos.',
  'auth/network-request-failed': 'Sem conexão com o serviço de login.',
};

/** Entra no Firebase e devolve o ID token, que o servidor troca pelo cookie de sessão. */
export async function tokenDoFirebase(email: string, senha: string): Promise<string> {
  const auth = await obterAuth();
  const { signInWithEmailAndPassword } = await import('firebase/auth');
  try {
    const credencial = await signInWithEmailAndPassword(auth, email.trim(), senha);
    return await credencial.user.getIdToken();
  } catch (cause) {
    const codigo = (cause as { code?: string })?.code ?? '';
    throw new Error(MENSAGENS[codigo] ?? 'Não foi possível entrar. Tente de novo.');
  }
}

export async function sairDoFirebase() {
  if (!authPronto) return;
  const { signOut } = await import('firebase/auth');
  await signOut(await authPronto);
}
