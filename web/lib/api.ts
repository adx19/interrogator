// The app's API client: the signed-in user's token on every call; a 401 signs out.
import { createApiClient } from "./apiClient";
import { getSupabase } from "./supabase";

export const api = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "",
  getToken: async () => {
    const { data } = await getSupabase().auth.getSession();
    return data.session?.access_token ?? null;
  },
  onUnauthorized: () => {
    void getSupabase()
      .auth.signOut()
      .finally(() => window.location.replace("/signin")); // a full reload clears every state
  },
});
