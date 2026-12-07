# Owner-only, read-only supermarket import from bunq

Julius can import supermarket card purchases from the owner's bunq account so they do not have to be typed into the chat. The import uses Enable Banking (PSD2 account information service) in its free restricted production mode, which can only read accounts the owner linked to the Enable Banking application. Because of that restriction the feature is available to admin users only and stays invisible to every other account.

Access is read-only at three levels: the Enable Banking application is registered for AIS only, the `bank-sync` function can only call the authorisation, session and transaction-list endpoints (`endpoints.ts`), and the bunq consent itself is an account-information consent. Neither bunq API keys nor bunq OAuth are used: bunq API keys grant full account access and the bunq API requires a paid plan.

The import is deliberately narrow. Only booked outgoing EUR purchases at known supermarket chains (or with grocery MCC 5411) become pending items; incoming money, transfers to any account, and every other purchase are ignored. Pending items never touch totals until the owner confirms them, and confirmed or dismissed purchases are never imported again. Sync runs when the app is opened or returns to the foreground; nothing runs in the background.

The Enable Banking private key lives only in Supabase function secrets (`EB_APP_ID`, `EB_PRIVATE_KEY`, `EB_REDIRECT_URL`), never in the repository. Bank consent lasts 89 days and must then be renewed from Settings.
