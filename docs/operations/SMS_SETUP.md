# Setting up text messages (SMS)

Indian mobile networks deliver a business message only if the company, its sender header and the exact text are registered on a DLT portal. Bankscart refuses to send a text without those IDs, so nothing is lost silently. Until it is set up, the sandbox keeps texts in the staff outbox, marked as not sent.

## Steps

1. Register the company on one operator's DLT portal. You get an **entity ID**.
2. Register a **header** (sender name).
3. Register the four templates below, exactly as written, as service or transactional templates. You get an ID for each.
4. Choose an SMS provider that keeps its data in India, and link it on the DLT portal.
5. In `.env.local`:
   - `SMS_PROVIDER_API_URL` and `SMS_PROVIDER_API_KEY`
   - `SMS_DLT_ENTITY_ID`
   - `SMS_SENDER_ID` (the header)
   - `SMS_DLT_TEMPLATES`, on one line: `CONTACT_CHANGE_CODE.en=<id>,CONTACT_CHANGE_CODE.hi=<id>,CONTACT_CHANGED_OLD.en=<id>,CONTACT_CHANGED_OLD.hi=<id>`
6. Restart the app. Admin > Integrations shows SMS as set up only when all of this is there.

Bankscart sends JSON with `to`, `text`, `senderId`, `dltEntityId` and `dltTemplateId`. Most providers name these fields differently, so the chosen provider will need a small adapter.

## Templates to register

**CONTACT_CHANGE_CODE.en** (One-time code to confirm a new mobile number, English)

```
Bankscart: your code is {#var#}. It works for 10 minutes. Do not share it with anyone, including our staff. If you did not ask for this, ignore this message.
```

**CONTACT_CHANGE_CODE.hi** (One-time code to confirm a new mobile number, Hindi)

```
Bankscart: आपका कोड {#var#} है। यह 10 मिनट तक चलेगा। इसे किसी को न बताएँ, हमारी टीम को भी नहीं। अगर आपने यह नहीं माँगा, तो इसे अनदेखा करें।
```

**CONTACT_CHANGED_OLD.en** (Warning to the old number after a change, English)

```
Bankscart: the mobile number on your account was changed to {#var#}. If this was not you, contact support straight away.
```

**CONTACT_CHANGED_OLD.hi** (Warning to the old number after a change, Hindi)

```
Bankscart: आपके खाते का मोबाइल नंबर बदलकर {#var#} कर दिया गया है। अगर यह आपने नहीं किया, तो तुरंत सहायता से संपर्क करें।
```
