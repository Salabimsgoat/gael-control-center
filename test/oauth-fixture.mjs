const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (input === "https://discord.com/api/v10/oauth2/token") {
    if (init.body.has("client_secret") || !/^[\w-]{43}$/.test(init.body.get("code_verifier") || "")) {
      return Response.json({ error: "invalid_request" }, { status: 400 });
    }
    return Response.json({ access_token: init.body.get("code") });
  }
  if (input === "https://discord.com/api/v10/users/@me") {
    const id = init.headers.Authorization === "Bearer allowed" ? "123456789012345678" : "223456789012345678";
    return Response.json({ id, username: "Operador de teste", global_name: null, avatar: null });
  }
  return realFetch(input, init);
};
