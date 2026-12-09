# Sharing your event photos with MeriTasveer (organizer guide)

MeriTasveer finds people's photos inside a Google Drive folder **you own**. Your
original photos never leave your Drive and are never made public. You only grant
**read-only** access to a single folder, and only to MeriTasveer's service
account.

You never need to:
- make any folder or photo **public**,
- share your **whole Drive**, or
- give **edit** or **owner** access.

---

## What you'll be asked for

- The MeriTasveer **service account email**. It looks like
  `meritasveer-drive@<project>.iam.gserviceaccount.com`. The platform owner
  gives you this. (It is not a normal person's Gmail — it is a robot account the
  app uses to read photos.)
- A **link** to your event folder (Step 1).

---

## Step 1 — Put the event's photos in one folder

1. In Google Drive, create a folder for the event, e.g. `MechQuish 2026`.
2. Put all the event photos inside it (subfolders are fine).
3. Keep this folder **owned by you**. Do not move it into a shared drive you do
   not control.

---

## Step 2 — Share the folder with the service account as *Viewer*

1. Right-click the folder → **Share**.
2. In **Add people and groups**, paste the **service account email** you were
   given.
3. Set its role to **Viewer** (read-only). Do **not** choose Editor.
4. Turn **off** "Notify people" (the robot account has no inbox).
5. Click **Share** / **Send**.

That is the only access the app needs. You can revoke it any time from the same
Share dialog, and the app immediately loses access.

---

## Step 3 — Copy the folder link

1. Right-click the folder → **Copy link** (or **Share → Copy link**).
2. Paste that link to the platform owner / into the event setup field.

The link looks like:

```
https://drive.google.com/drive/folders/1AbCDef...XyZ
```

The long code after `/folders/` is the folder ID the app stores.

---

## Step 4 — Verify MeriTasveer can see the folder

After setup, the app should list the folder and start indexing it from the
**organizer's local indexing utility** (not from the website — indexing is too
heavy for the free hosting tier). If it reports it cannot see the folder:

- Re-check that you shared it with the **exact** service account email.
- Re-check the role is **Viewer**, not "Restricted".
- Make sure you shared the folder itself, not just individual files.

---

## Important: "can read" is NOT "owns" — folder-control verification

The app being able to **read** your folder only proves you shared it with the
service account. It does **not** prove you actually control or own that folder —
anyone could paste a link to a folder that was merely shared with them.

Because event photos are personal, MeriTasveer must verify **control** of the
folder before it will index faces from it, not just read access. Acceptable
ways to establish control (the real flow must implement one of these):

- The organizer is signed in with the **same Google account** that owns the
  folder, and the app confirms ownership via the Drive API
  (`owners` / `capabilities.canEdit` on the folder), **or**
- A **proof-of-control challenge**: the app asks the organizer to create or
  rename a specific marker file/subfolder inside the folder, then confirms it
  appeared — something only someone with write access to that folder can do.

> **Flagged for the product/auth workstream:** read access via the service
> account must **not** be treated as proof of ownership. Until a control check
> exists, an organizer could point the app at a folder they do not own. Do not
> index a folder on read access alone.

---

## Revoking access later

Open the folder → **Share**, find the service account email, and set it to
**Remove**. The app can no longer read the folder. Photos already shown to
participants in an active search remain viewable until that search expires
(`SEARCH_SESSION_TTL_MINUTES`); after that nothing is reachable.
