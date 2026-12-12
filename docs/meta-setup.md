# Connect Instagram with Meta, step by step

This guide sets up the Meta app that connects FChat to your Instagram account. It is the same 7-step guide you see in your dashboard under **Connect your accounts**, with a screenshot of every Meta screen. The app is yours and free: Meta gives you access to your own account without going through App Review.

It takes about 15 minutes and you only do it once. It works the same on Windows and Mac, since everything happens in the browser. Keep FChat open in one tab and Meta in another.

> **About the screenshots.** The FChat dashboard is available in English and Spanish, and the labels here are the English ones. The FChat screenshots show the Spanish interface. The Meta screenshots show the Meta dashboard in Spanish; yours follows the language of your Facebook account.

![The Connect your accounts guide inside FChat](img/fchat-02-vincula-tus-redes.webp)

In the dashboard, every value you need to paste in Meta has a **Copy** button and already includes the address of your FChat. In this guide it appears as `https://your-fchat.vercel.app`: replace it with yours. Each step is checked off in FChat on its own once it detects you did it.

Meta, Vercel and GitHub change their dashboards often. If a button has a different name, look for the closest one. Screenshots are from November 2026.

## Which login your app uses

Meta offers two ways for an app to connect an Instagram account, and FChat supports both since version 1.2:

| | Unified Login | Instagram Login |
| --- | --- | --- |
| For | New Meta apps. It is what Meta recommends now | Apps created before FChat 1.2 |
| Meta product | Facebook Login for Business, with a configuration | API setup with Instagram login |
| Needs | A free business portfolio and your Instagram account added to it | Only your Instagram account |
| What you paste in FChat | App ID, App secret and Configuration ID | Instagram app ID and Instagram app secret |
| Access | A system-user token that never expires | A token that lasts 60 days and FChat renews every day |
| Variables | `META_APP_ID`, `META_APP_SECRET`, `META_CONFIG_ID` | `IG_APP_ID`, `IG_APP_SECRET` |

**If you already installed FChat and your account is connected, you do not need to do anything.** Your app keeps using Instagram Login and FChat keeps renewing its access. Both logins can live side by side in the same installation.

If you are creating your Meta app now, follow steps 1, 6 and 7 below and, instead of steps 2 to 5, the section [Unified Login, for new apps](#unified-login-for-new-apps). If your new app still shows **API setup with Instagram login**, you can also use the original steps 2 to 5.

**In this guide**

1. [Prepare your Instagram](#1-prepare-your-instagram)
2. [Create your app in Meta](#2-create-your-app-in-meta)
3. [Paste your app details in FChat](#3-paste-your-app-details-in-fchat)
4. [Set up the webhook](#4-set-up-the-webhook)
5. [Connect your Instagram account](#5-connect-your-instagram-account)
6. [Publish your app](#6-publish-your-app)
7. [Create your first automation and test it](#7-create-your-first-automation-and-test-it)
- [Unified Login, for new apps](#unified-login-for-new-apps)
- [Troubleshooting](#troubleshooting)
- [Instagram limits worth knowing](#instagram-limits-worth-knowing)

## 1. Prepare your Instagram

![Step 1 in FChat: prepare your Instagram](img/fchat-03-paso-instagram.webp)

Do all of this in the Instagram app on your phone, with your account:

1. Your account must be **professional**, business or creator. Switch it in **Settings** › **Account type and tools** › **Switch to professional account**. It is free and you keep your followers.
2. Let FChat read your messages: **Settings** › **Messages and story replies** › **Message controls** › **Connected tools** › turn on **Allow access to messages**. Without this, Instagram does not notify FChat about messages.
3. Have a **second Instagram account** ready to test at the end. It can be a secondary account of yours or one from someone you trust. Comments from your own account do not trigger automations.

## 2. Create your app in Meta

![Step 2 in FChat: create your app in Meta](img/fchat-04-paso-app.webp)

1. Go to [developers.facebook.com/apps](https://developers.facebook.com/apps/) with your Facebook account. If it is your first time, Meta asks you to register as a developer: accept the terms, confirm your account with the code you receive and continue. It is free.
2. In **Apps**, click **Create app**.

   ![Meta app list with the Create app button](img/meta-01-apps.webp)

3. **App details.** Type a name that does not say "Instagram" or "Meta", for example "My replies". Meta does not accept names with its trademarks. Check the contact email and click **Next**.

   ![App details: name and contact email](img/meta-02-detalles.webp)

4. **Use cases.** The Instagram one is not under "Featured": in the list on the left click **Business messaging** and select **Manage messaging & content on Instagram**. At the bottom it should say "1 use case added". Click **Next**.

   ![Business messaging filter with the Instagram use case selected](img/meta-03-caso-de-uso.webp)

5. **Business.** Select **I don't want to connect a business portfolio yet.** and click **Next**. If you already have a Meta Business portfolio you can pick it: it makes no difference for FChat.

   ![Business screen with the option to not connect a portfolio](img/meta-04-portfolio.webp)

6. **Requirements.** It should say that no requirements were identified. Click **Next**.
7. **Overview.** Check that the Instagram use case is listed and click **Create app**. Meta may ask for your Facebook password.

   ![Wizard overview with the Create app button](img/meta-05-resumen.webp)

You land on your app's **Dashboard**. At the bottom, under **Use cases in this app**, click **Manage messaging & content on Instagram**: everything for steps 3, 4 and 5 is there.

![App dashboard with the Instagram use case](img/meta-06-panel.webp)

## 3. Paste your app details in FChat

In Meta you are now in **Use cases** › **Customize**. The top of the left menu should say **Instagram API**. In that menu, click **API setup with Instagram login**.

![API setup with Instagram login, with the app ID and secret](img/meta-07-datos-de-la-app.webp)

Meta shows an orange notice recommending "unified login". These steps use the setup with Instagram login, which still works for apps that have it. For a new app you can use Unified Login instead: see [Unified Login, for new apps](#unified-login-for-new-apps).

Copy these two values from the card at the top:

- **Instagram app ID**: a long number.
- **Instagram app secret**: click **Show** to see it. Meta may ask for your Facebook password.

Paste them in FChat, in step 3 of **Connect your accounts**, and click **Save changes**. You should see a confirmation that they were saved.

![Step 3 in FChat with the app ID and secret saved](img/fchat-05-datos-de-la-app.webp)

- **Careful:** it is the **Instagram** app ID, the one on that card. It is not the Meta app ID shown at the very top or in App settings › Basic. If you paste the other one, the "Connect Instagram" button fails.
- Section **1. Add required messaging permissions** already includes `instagram_business_basic`, `instagram_business_manage_comments` and `instagram_business_manage_messages`. You do not need to change anything.
- FChat stores the secret encrypted in your database. If you prefer, you can set both values in Vercel as `IG_APP_ID` and `IG_APP_SECRET`: the variables take priority over what you paste in the dashboard.

## 4. Set up the webhook

The webhook is the address where Meta notifies FChat about every comment and message.

![Step 4 in FChat with the webhook URL and token](img/fchat-06-webhook.webp)

On the same Meta screen, open section **3. Configure webhooks**:

![Configure webhooks section in Meta, with the subscribed fields](img/meta-09-webhooks.webp)

1. **Callback URL:** paste the one you copied from FChat, in this format: `https://your-fchat.vercel.app/webhook`.
2. **Verify token:** paste the one FChat shows in step 4. Use the **Copy** button so no spaces sneak in.
3. Click **Verify and save**. Once Meta verifies it, FChat shows that Meta verified your webhook and the step is checked off on its own.
4. In the field table below, turn on **Subscribed** for **comments**, **messages** and **messaging_postbacks**. The rest can stay off.

The screenshot shows every field set to **Subscribed** because it is a test app. Those three are all FChat needs.

Above that section Meta warns that the app must be published to receive webhooks. That is expected: you publish it in step 6.

If verification fails:

- Check that the address ends in `/webhook` with no extra slash.
- Check that the token is identical: copy it again with the button.
- Open your FChat in the browser: if it does not load, Meta cannot reach it either.

## 5. Connect your Instagram account

![Step 5 in FChat with the redirect URL and the Connect Instagram button](img/fchat-07-conectar.webp)

1. In FChat, in step 5, copy the **Valid OAuth redirect URI**. It looks like this: `https://your-fchat.vercel.app/api/instagram/callback`.
2. In Meta, in section **4. Set up Instagram business login**, click **Business login settings**.

   ![Set up Instagram business login section](img/meta-10-inicio-de-sesion.webp)

3. In the window that opens, paste the address under **OAuth redirect URIs** and click **Save**. The other two fields are optional.

   ![Business login settings window](img/meta-11-redireccion.webp)

4. Go back to FChat and click **Connect Instagram**. Log in with the Instagram account you want to automate and accept the permissions.

When you come back, FChat confirms that Instagram is connected and your account shows up in **Your channels** as **Connected**. Access lasts 60 days and FChat renews it on its own every day.

![Instagram connected in Connect your accounts](img/fchat-10-instagram-conectado.webp)

If another Instagram account is logged in on your browser, Instagram connects that one. Log out on instagram.com or use a private window before clicking **Connect Instagram**.

**If the button does not work, connect with a token.** In Meta, in section **2. Generate access tokens**, click **Add account** and log in with your Instagram. Next to your account click **Generate token** and copy it. Paste it in Vercel as the `IG_ACCESS_TOKEN` variable, of type **Secret**, and publish again with **Redeploy**. Both steps are explained with screenshots in the README, in [Add or change a variable](../README.md#add-or-change-a-variable) and [Redeploy](../README.md#redeploy). FChat imports it on startup and renews it on its own afterwards.

![Generate access tokens section in Meta](img/meta-08-tokens.webp)

In that same section, the **Webhook subscription** column should say it is on. FChat turns it on by itself when it connects the account. If it is off, click **Reactivate webhooks** under **Your channels** in FChat.

## 6. Publish your app

While the app is in Development mode, Meta only sends comments from people who have a role in it. Once published, it works for everyone.

![Step 6 in FChat with the privacy and data deletion URLs](img/fchat-08-publicar.webp)

1. In Meta, in the left menu: **App settings** › **Basic**. Fill in:
   - **Privacy policy URL:** `https://your-fchat.vercel.app/privacy`
   - Under **User data deletion**, choose **Data deletion instructions URL** and paste `https://your-fchat.vercel.app/data-deletion`.
   - **App icon:** a square 1024 × 1024 pixel image, for example your logo.
   - **Category:** the one that best describes your business.

   At the very bottom, click **Save changes**.

   ![Basic app settings in Meta](img/meta-13-basica.webp)

2. In the left menu, click **Publish** and then the **Publish** button at the bottom right. When it is done, **Published** appears next to **Publish**.

   The screenshot is from an app that was already published, which is why it says **Published**. On yours, that word only appears after you click the **Publish** button.

   ![Publish page with the app published](img/meta-14-publicar.webp)

3. Section **5. Complete app review** can be skipped: Meta says it is not needed if you only use the app for your own accounts. Do not submit the app for review.

   ![Complete app review section](img/meta-12-revision.webp)

If Meta asks you to confirm your identity, verify your account or complete any detail, do it. Meanwhile Instagram may answer "API access blocked". It usually clears up on its own a few hours after you complete what it asks.

The `/privacy` and `/data-deletion` pages come with every installation. They are a starting point: review them and adapt them to your case.

## 7. Create your first automation and test it

![Step 7 in FChat: create your first automation](img/fchat-09-primera-automatizacion.webp)

1. In FChat: **Automations** › **Templates** › **Auto-DM links from comments**, or **Get followers before sending the link** if you want people to follow you before they get it.
2. Pick the post, a keyword such as `LINK`, and your link. Click **Publish**.
3. From your **second account**, comment `link` on that post. Upper or lower case and accents do not matter.
4. The second account should receive the message with the button. Tap it and follow the steps until you get the link. The conversation shows up in the FChat **Inbox**.

The full walkthrough, with screenshots of the wizard, the Inbox and the stats, is in the [README](../README.md#step-6-create-your-first-automation).

## Unified Login, for new apps

Unified Login is Meta's Facebook Login for Business with a configuration. It replaces steps 2 to 5 above. Steps 1, 6 and 7 stay the same. In FChat, step 3 of **Connect your accounts** has a **How your app logs in** choice: pick **Unified Login** and the guide in the dashboard switches to these steps.

> There are no screenshots of these screens yet. Meta changes them often: if a name is different, look for the closest one.

### A. Prepare a business portfolio

1. Go to [business.facebook.com](https://business.facebook.com/) and create a **business portfolio** if you do not have one. It is free. Without a portfolio, Meta does not offer Unified Login.
2. In the portfolio, go to **Settings** › **Accounts** › **Instagram accounts** and add your Instagram account. Log in with it when Meta asks.
3. If your Instagram account is linked to a Facebook Page, add that Page to the portfolio too, under **Settings** › **Accounts** › **Pages**.

### B. Create your app

1. In [developers.facebook.com/apps](https://developers.facebook.com/apps/), click **Create app**.
2. Type a name that does not say "Instagram" or "Meta", for example "My replies".
3. In **Use cases**, under **Business messaging**, select **Manage messaging & content on Instagram**.
4. In **Business**, **connect your business portfolio**. This is the difference with the original step 2.
5. Finish with **Next** and **Create app**.

### C. Copy the App ID and App secret

In your app: **App settings** › **Basic**. Copy the **App ID** and the **App secret**, which you see after clicking **Show**. These are the Meta app values, not the Instagram ones.

### D. Create the login configuration

1. Go to **Use cases** › **Manage messaging & content on Instagram** › **API setup with Facebook login**. If Meta asks you to add **Facebook Login for Business**, add it.
2. Open **Facebook Login for Business** › **Configurations** and click **Create configuration**.
3. Give it a name, for example "FChat", and choose the **General** login variation.
4. For the access token type, choose **System-user access token**, and for the expiration, **Never**.
5. For assets, choose **Instagram accounts** and, if your Instagram is linked to a Facebook Page, **Pages** too.
6. Tick these permissions. In FChat each one has a copy button:
   - `instagram_basic`
   - `instagram_manage_comments`
   - `instagram_manage_messages`
   - `pages_show_list`
   - `pages_read_engagement`
   - `pages_manage_metadata`
7. Create the configuration and copy its **Configuration ID**, a long number.

### E. Paste the three values in FChat

In FChat, step 3 of **Connect your accounts**: choose **Unified Login**, paste the **App ID**, the **App secret** and the **Configuration ID**, and click **Save changes**. FChat stores the secret encrypted. If you prefer variables, set `META_APP_ID`, `META_APP_SECRET` and `META_CONFIG_ID` in Vercel: they need to be all three and they take priority over the dashboard and over `IG_APP_ID` and `IG_APP_SECRET`.

### F. Set up the webhook

In **API setup with Facebook login**, open **Configure webhooks** and do the same as in step 4: paste the **Callback URL** and the **Verify token** from FChat, click **Verify and save** and subscribe **comments**, **messages** and **messaging_postbacks**.

### G. Connect your Instagram account

1. In FChat, step 5, copy the **Valid OAuth redirect URI**.
2. In Meta: **Facebook Login for Business** › **Settings** › **Valid OAuth Redirect URIs**. Paste it and save.
3. In FChat click **Connect Instagram**. Log in with your Facebook, choose your portfolio and tick your Instagram account. FChat connects every account you tick.

Your account shows up in **Your channels** with **Access never expires**. FChat does not renew this access because it does not need to.

**Connect with a token instead.** In your business portfolio: **Settings** › **Users** › **System users**. Create a system user, assign it your app and your Instagram account, and generate a token with the permissions from part D and no expiration. Paste it in Vercel as `IG_ACCESS_TOKEN`, of type **Secret**, and **Redeploy**. FChat tells the two kinds of tokens apart on its own: Instagram Login tokens start with `IG` and Unified Login ones with `EAA`.

If the account shows **No active notifications** after connecting, click **Reactivate webhooks** under **Your channels**.

## Troubleshooting

**No message arrives when I comment.**

1. Comment from **another account**: comments from your own account do not trigger anything.
2. Check that the automation says **Active** and that it is set on the post where you commented.
3. Check that the Meta app says **Published** and that the webhook is verified, with **comments**, **messages** and **messaging_postbacks** set to **Subscribed**.
4. In Vercel › your project › **Logs**, comment again and look for a request to `/webhook` or `/api/webhooks/instagram`. If nothing shows up, Meta is not sending notifications: check the webhook URL and that the app is published. If it shows up with status 403, the app secret does not match: paste it again in step 3.

**The first message arrives, but tapping the button does nothing.** The **messaging_postbacks** subscription is missing, or **Allow access to messages** is off in the Instagram app.

**Meta says "API access blocked".** Meta is reviewing your developer account or your app. Go to [developers.facebook.com](https://developers.facebook.com/apps/), check **Required actions** and the notifications bell, and complete what it asks. It usually clears up in a few hours.

**The webhook does not verify.** The address must end in `/webhook` and the token must be identical to the one in FChat. Your FChat must open in the browser.

**"Connect Instagram" fails.** With Instagram Login, check that you pasted the **Instagram** app ID, not the Meta one. With Unified Login it is the other way around: the **App ID** from App settings › Basic, plus the Configuration ID. In both cases the redirect URL must be saved in Meta exactly as you copied it from FChat. As a fallback, connect with a token as in step 5 or part G.

**Unified Login says no Instagram account was granted.** When Meta asks, tick your Instagram account. If it is not in the list, add it to your business portfolio, as in part A, and connect again.

**It asks people to follow even though they already follow you.** Instagram can take a few seconds to report a new follower: have them tap **Following** again. If it never recognizes them, change **Times to ask** in the automation from **Until they follow** to a number, for example 2: after that many asks, the link is sent anyway.

## Instagram limits worth knowing

- You can send **one private reply per comment**, within 7 days.
- After that, the conversation continues only if the person replies or taps a button, and within 24 hours of their last message.
- To know whether someone follows you, Instagram requires that person to have tapped something first. That is why the first message has a button.
- With Instagram Login, access lasts 60 days and FChat renews it on its own every day with the `/api/cron` task. With Unified Login, the system-user access never expires.
- Without App Review, the app works for the Instagram accounts you connect yourself. To manage other people's accounts, Meta requires an app review.
