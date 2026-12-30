# Rollcall · QR attendance

**[Open the live app](https://div68143.github.io/sb1-zmtvvk/)**

## Public edition

The live version uses [web](web/) on GitHub Pages and a [shared data service](service/) with persistent storage. It opens a new workspace automatically. Use **Workspace** to copy the private key for use on another device. Keep it confidential. Use test data only.

Create an item and share its invitation link with another browser or device. Each organizer controls their own records. Use a private window to try the guest flow.

## Local Python edition

The original Python application below runs independently with local accounts and its own database. Local and online data are separate.

Start a class, show a rotating QR code, confirm check-ins and export the class register.

1. Register the first account locally as the teacher. Start a session. The page refreshes every 20 seconds unless you are typing a new class name.
2. Open a private browser window for a student. Create a second account and enter the session number and class code. Each student can check in once.
3. Refresh the teacher page, download the CSV, then close the session. A closed session immediately stops accepting codes. Timestamps use UTC.

For a phone demonstration on a trusted private network, first create the teacher account on localhost. Restart with HOST set to 0.0.0.0 and PUBLIC_URL set to a reachable address such as http://192.168.1.20:5013 using your own computer's LAN IP. Open that same address on the computer and phone. A student can scan with the phone camera, sign in and confirm the check-in. Localhost on a phone points to the phone itself. Use disposable test accounts on HTTP.

The code changes each minute. The current and previous minute are accepted for scan delays. Codes can be shared, so this does not establish physical presence or verify enrollment. This edition supports a single teacher per database.

## Run locally

The working Python edition is in [studio](studio/). The earlier JavaScript prototype remains in the repository for reference. The Python edition is independent and uses Flask and SQLite.

From the project root with Python 3.12 installed, run the following in a virtual environment.

~~~sh
cd studio
python -m pip install -r requirements.txt
python app.py
~~~

Open [localhost](http://127.0.0.1:5013/). Enter a username of 3–32 letters, numbers, periods, underscores or hyphens and a password of at least eight characters, then choose **Create account**. Use **Sign in** on subsequent visits.

Run `python -m unittest -v` inside studio. Tests use temporary databases.

## Data and deployment

The first run creates local.sqlite3 and .session-key in studio. Keep both private. Accounts use hashed passwords and forms use session-bound CSRF tokens. Use the provided development server for local demonstrations. Public deployment would require a production server, HTTPS, rate limiting, backups and managed account recovery.
