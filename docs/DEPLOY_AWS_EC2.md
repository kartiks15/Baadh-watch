# Hosting Baadhi Watch on AWS EC2 with a free DuckDNS name

By the end you will have the dashboard live at **https://yourname.duckdns.org**, running on your own EC2 server, with a free HTTPS certificate. It restarts by itself after a crash or a reboot.

The guide assumes you work from **Windows PowerShell** on your PC. Commands in `powershell` blocks run on your PC. Commands in `bash` blocks run on the server after you have connected with SSH.

Throughout, replace:

- `yourname` with the DuckDNS name you pick (for example `baadhiwatch`);
- `<PUBLIC-IP>` with your instance's public IPv4 address.

---

## 0. How it fits together

```
visitor ──https──► yourname.duckdns.org ──► EC2 public IP
                                             │
                                  nginx (ports 80/443, HTTPS, rate limits)
                                             │
                     uvicorn on 127.0.0.1:8000 (FastAPI + built dashboard), run by systemd
                                             │
                     data/runs/ (saved runs) · data/osm_extracts/ · backend/models/water_unet.onnx
```

- **DuckDNS** gives you a free name and keeps pointing it at your server. A small script updates it every 5 minutes, because the public IP changes whenever you stop and start the instance. That means you don't need an Elastic IP.
- **Read-only mode is on by default.** Visitors can open the Trishuli case study and every saved run, toggle layers, read the reports, ask the copilot, trace flow paths and download exports. They **cannot** start new runs, cancel runs or delete runs. Without this, anyone on the internet could use up your Sentinel Hub quota or delete your results. You still run new areas yourself over SSH ([step 11](#11-running-new-areas-yourself)).

## 1. Costs and which instance to pick

Prices change and differ by region, so check the [EC2 pricing page](https://aws.amazon.com/ec2/pricing/on-demand/) for your region. Rough on-demand figures:

| Item | Rough cost |
|---|---|
| Public IPv4 address (every instance that has one) | about $0.005/hour ≈ $3.60/month |
| 30 GB gp3 disk | about $2.40/month, charged even while the instance is stopped |
| t3.small (2 GB RAM) | about $15/month |
| t3.medium (4 GB RAM) | about $30–35/month |
| t3.large (8 GB RAM) | about $60–70/month |

**Free tier.** When you launch, the wizard tags some instance types **"Free tier eligible"**. Which types get the tag depends on how old your AWS account is: newer accounts get credits rather than 12 months free, and some see larger types such as `c7i-flex.large` (4 GB) or `m7i-flex.large` (8 GB) tagged. Pick the tagged type with the **most memory**.

How much memory you need:

- **Showing saved runs only (read-only demo):** 1–2 GB is enough with a 2 GB swap file. Even `t3.micro` or `t3.small` works.
- **Running new areas on the server:** at least 4 GB (`t3.medium`) plus a 4 GB swap file for small areas. A case-study-sized area (about 50 × 55 km) is safer with 8 GB. Peak memory hasn't been measured on Linux, so watch `free -h` during your first big run.

**Region.** Pick one close to your viewers, for example **Asia Pacific (Mumbai) ap-south-1** for India and Nepal.

## 2. Get a DuckDNS name

1. Go to https://www.duckdns.org and sign in (GitHub or Google works).
2. In **sub domain**, type the name you want (for example `baadhiwatch`) and click **add domain**.
3. Keep the page open. You need two things from it:
   - your **token**, shown at the top. Treat it like a password: anyone with it can repoint your name. Never paste it into chat or commit it.
   - the **current ip** box next to your domain. You'll fill it in at step 4.

## 3. Launch the EC2 instance

In the AWS console, open **EC2 → Instances → Launch instances**:

| Setting | Value |
|---|---|
| Name | `baadhi-watch` |
| Image (AMI) | **Ubuntu Server 24.04 LTS**, architecture **64-bit (x86)**. Avoid Arm/Graviton: some Python packages may lack ready-made Arm builds. |
| Instance type | see [step 1](#1-costs-and-which-instance-to-pick) |
| Key pair | **Create new key pair** → name `baadhi-watch`, type RSA, format **.pem** → it downloads `baadhi-watch.pem`. Keep it safe; AWS can't give it to you again. |
| Network settings → Edit | Auto-assign public IP: **Enable**. Create a security group with three inbound rules: **SSH (22)** with source **My IP**; **HTTP (80)** with source **Anywhere (0.0.0.0/0)**; **HTTPS (443)** with source **Anywhere (0.0.0.0/0)**. |
| Storage | **30 GiB gp3** |

Click **Launch instance**. When it shows *Running*, open it and copy the **Public IPv4 address**.

## 4. Point DuckDNS at the server

On duckdns.org, paste the public IP into **current ip** next to your domain and click **update ip**. Within a minute or so, `yourname.duckdns.org` resolves to your server. Check from PowerShell:

```powershell
nslookup yourname.duckdns.org
```

From [step 9](#9-keep-duckdns-up-to-date-automatically) on, the server updates this by itself.

## 5. Connect with SSH from Windows

Windows 10/11 include `ssh` and `scp`. Move the key into your `.ssh` folder and lock down its permissions. Without that, SSH refuses the key with "UNPROTECTED PRIVATE KEY FILE".

```powershell
New-Item -ItemType Directory -Force $HOME\.ssh
Move-Item $HOME\Downloads\baadhi-watch.pem $HOME\.ssh\
icacls $HOME\.ssh\baadhi-watch.pem /inheritance:r
icacls $HOME\.ssh\baadhi-watch.pem /grant:r "$($env:USERNAME):(R)"
```

Connect, and type `yes` the first time it asks about the fingerprint:

```powershell
ssh -i $HOME\.ssh\baadhi-watch.pem ubuntu@<PUBLIC-IP>
```

You are now on the server. Everything in `bash` blocks below runs here.

## 6. Set up the server

### 6.1 Swap file

Swap lets the server borrow disk space when memory runs out. Use `2G` on a small instance, or `4G` if you plan to run new areas.

```bash
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

### 6.2 System packages

Ubuntu 24.04 comes with Python 3.12, which is the version the project uses.

```bash
sudo apt update && sudo apt -y upgrade
sudo apt install -y python3-venv python3-pip git git-lfs nginx
git lfs install
```

### 6.3 Get the code and the AI model

```bash
git clone https://github.com/kartiks15/Baadh-watch.git ~/baadhi-watch
cd ~/baadhi-watch
git lfs pull
ls -lh backend/models/water_unet.onnx
```

The model file must be about **94 MB**. If it shows only about 130 bytes, Git LFS didn't download it: run `git lfs pull` again.

> **Private repository?** `git clone` will ask for a username and password. Use your GitHub username and a **fine-grained personal access token** (GitHub → Settings → Developer settings) with read-only *Contents* access to this repository. Alternatively, add a read-only **deploy key** (repository → Settings → Deploy keys) and clone with the `git@github.com:` address.

### 6.4 Python environment

This takes a few minutes.

```bash
cd ~/baadhi-watch
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r backend/requirements.txt
```

### 6.5 Keys (.env)

Create the file at the repository root and paste your keys into it. Type them on the server only; never paste them into chat, an issue or a commit.

```bash
nano ~/baadhi-watch/.env
```

```ini
SH_CLIENT_ID=...
SH_CLIENT_SECRET=...
OHSOME_API_KEY=...
OPENROUTER_API_KEY=...
OPENROUTER_MODEL=nvidia/nemotron-3-super-120b-a12b
```

Save with `Ctrl+O`, `Enter`, then exit with `Ctrl+X`. Then make the file readable only by you:

```bash
chmod 600 ~/baadhi-watch/.env
```

Notes on the keys:

- **Sentinel Hub and ohsome keys** are only needed for new runs. A read-only demo works without them.
- **The OpenRouter key powers the AI report and the Ask tab** for every visitor. nginx limits each visitor to a few requests a minute, but also set a **credit limit on this key** in your OpenRouter dashboard. If you leave the key out, the dashboard uses the built-in template reports instead, with the same numbers.

## 7. Copy the dashboard and the saved runs from your PC

These files are not in git: `data/` is in `.gitignore` and the built dashboard (`frontend/dist`) is generated. Build the dashboard and pack everything on your **PC**:

```powershell
cd "D:\codes\devpost hacathon\frontend"
npm run build
cd ..
tar -czf $HOME\baadhi-data.tgz frontend/dist data/runs data/osm_extracts/nepal-260801
scp -i $HOME\.ssh\baadhi-watch.pem $HOME\baadhi-data.tgz ubuntu@<PUBLIC-IP>:~/
```

What goes into the archive (about 0.5 GB before compression):

| Folder | What it is |
|---|---|
| `frontend/dist` | the built dashboard |
| `data/runs/3014ddb4f134` | Trishuli case study (EMSR927), the run behind the **Open case study** button |
| `data/runs/aff913df1d14` | Trishuli upper reach |
| `data/runs/5b8892da23a3` | Chamoli 2021 |
| `data/runs/6e9dddb55060` | Chamoli 2021, wide area |
| `data/osm_extracts/nepal-260801` | pre-flood OpenStreetMap index for Nepal (262 MB), used by new runs in Nepal |

Don't copy `data/cache` (3.5 GB): it is only a download cache and refills itself.

Unpack on the **server**:

```bash
tar -xzf ~/baadhi-data.tgz -C ~/baadhi-watch && rm ~/baadhi-data.tgz
ls ~/baadhi-watch/data/runs
```

## 8. Run it as a service

### 8.1 Quick test by hand

```bash
cd ~/baadhi-watch/backend
READ_ONLY=1 ../.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open a **second** PowerShell window, SSH in again, and run:

```bash
curl -s http://127.0.0.1:8000/api/health
```

You should see JSON with `"read_only":true` and `"model":"U-Net/resnet34 trained on Sen1Floods11"`. Stop the test server in the first window with `Ctrl+C`.

### 8.2 systemd service

systemd starts the app at boot and restarts it if it crashes. The service file is [deploy/baadhi-watch.service](../deploy/baadhi-watch.service).

```bash
sudo cp ~/baadhi-watch/deploy/baadhi-watch.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now baadhi-watch
systemctl status baadhi-watch --no-pager
```

To follow the log live, run `journalctl -u baadhi-watch -f` (stop following with `Ctrl+C`).

The service runs exactly **one** uvicorn worker. Keep it that way: the run queue and the "one run at a time" lock live inside that one process.

### 8.3 nginx in front

nginx receives visitors on port 80, and later 443, then passes them to the app. It also compresses the large map layers and rate-limits each visitor. The config file is [deploy/nginx-baadhi-watch.conf](../deploy/nginx-baadhi-watch.conf).

```bash
sudo cp ~/baadhi-watch/deploy/nginx-baadhi-watch.conf /etc/nginx/sites-available/baadhi-watch
sudo sed -i 's/YOURNAME.duckdns.org/yourname.duckdns.org/' /etc/nginx/sites-available/baadhi-watch
sudo ln -s /etc/nginx/sites-available/baadhi-watch /etc/nginx/sites-enabled/baadhi-watch
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

Now open **http://yourname.duckdns.org** in your browser. The dashboard should load, and **Open case study** should show the Trishuli results straight away.

## 9. Keep DuckDNS up to date automatically

Store your DuckDNS name and token in a private file on the server:

```bash
mkdir -p ~/duckdns
nano ~/duckdns/duckdns.env
```

```ini
DUCKDNS_DOMAIN=yourname
DUCKDNS_TOKEN=paste-your-token-here
```

Write the name only, without `.duckdns.org`. Then lock the file and test the updater:

```bash
chmod 600 ~/duckdns/duckdns.env
bash ~/baadhi-watch/deploy/duckdns.sh && tail -1 ~/duckdns/duck.log
```

The log line must end in **OK**. Then schedule it with `crontab -e`, choosing `nano` if asked, and add these two lines at the bottom:

```
*/5 * * * * bash /home/ubuntu/baadhi-watch/deploy/duckdns.sh
@reboot sleep 30 && bash /home/ubuntu/baadhi-watch/deploy/duckdns.sh
```

The updater script is [deploy/duckdns.sh](../deploy/duckdns.sh). It hands the token to `curl` in a way that keeps it out of the server's process list.

## 10. Turn on HTTPS (free, Let's Encrypt)

The name must already point at the server (step 4), and port 80 must be open (step 3).

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourname.duckdns.org
```

certbot asks for an email address (for expiry warnings) and asks you to accept the Let's Encrypt terms. It then edits the nginx site to add HTTPS, including a redirect from http to https. Certificates renew automatically. To check renewal works:

```bash
sudo certbot renew --dry-run
```

Your site is now live at **https://yourname.duckdns.org**. 🎉

> After certbot has run, don't copy `deploy/nginx-baadhi-watch.conf` over the site file again: that would remove its HTTPS lines. If you must, run the certbot command again afterwards.

## 11. Running new areas yourself

Visitors can't start runs, but you can over SSH. A run takes a few minutes, so start it inside `tmux`; the run keeps going if your SSH connection drops.

```bash
tmux new -s run
cd ~/baadhi-watch/backend
../.venv/bin/python -m pipeline.run --bbox 79.55,30.40,79.80,30.60 --date 2021-02-07
```

- **Leave tmux running:** press `Ctrl+B`, then `D`. Run `tmux attach -t run` to come back.
- **Bounding box format:** `--bbox` is west,south,east,north in degrees.
- **Areas outside Nepal** need `OHSOME_API_KEY` in `.env`.
- **Where results appear:** finished runs show up in the dashboard's **History** for everyone.

**To let the browser start runs again** (anyone with the link could then do it), switch read-only off:

```bash
sudo sed -i 's/READ_ONLY=1/READ_ONLY=0/' /etc/systemd/system/baadhi-watch.service
sudo systemctl daemon-reload && sudo systemctl restart baadhi-watch
```

Switch it back with the same commands, swapping `0` and `1`.

## 12. Updating to a newer version

**On the server:**

```bash
cd ~/baadhi-watch
git pull
git lfs pull
.venv/bin/pip install -r backend/requirements.txt
sudo systemctl restart baadhi-watch
```

**If the dashboard (frontend) changed**, rebuild it on your **PC** and copy it over:

```powershell
cd "D:\codes\devpost hacathon\frontend"
npm run build
tar -czf $HOME\dist.tgz dist
scp -i $HOME\.ssh\baadhi-watch.pem $HOME\dist.tgz ubuntu@<PUBLIC-IP>:~/
```

Then replace the old build on the **server** and restart:

```bash
rm -rf ~/baadhi-watch/frontend/dist && tar -xzf ~/dist.tgz -C ~/baadhi-watch/frontend && rm ~/dist.tgz
sudo systemctl restart baadhi-watch
```

## 13. Troubleshooting

| What you see | Likely cause and fix |
|---|---|
| **502 Bad Gateway** | The app isn't running. Check `systemctl status baadhi-watch` and `journalctl -u baadhi-watch -n 50`. |
| The page shows only `{"message": "Baadhi Watch API. Build the frontend …"}` | `frontend/dist` was missing when the app started. Copy it (step 7), then `sudo systemctl restart baadhi-watch`. |
| The service won't start and the log mentions **protobuf** or **ONNX** | The model file is a Git LFS pointer, not the real model. Run `cd ~/baadhi-watch && git lfs pull`, then restart. |
| SSH says **UNPROTECTED PRIVATE KEY FILE** | Run the two `icacls` commands in step 5. |
| SSH **times out** | Your home IP changed. In EC2 → Security groups → Edit inbound rules, set the SSH source to **My IP** again. |
| certbot fails with a **challenge/timeout** error | The name doesn't point at the server yet (`nslookup yourname.duckdns.org` must show the instance IP), or port 80 is closed in the security group. |
| `duck.log` ends in **KO** | Wrong token, or `DUCKDNS_DOMAIN` includes `.duckdns.org`. Use the bare name. |
| The site works by IP but not by name | DNS still shows an old IP. Run the DuckDNS script by hand (step 9) and wait a minute. |
| A run dies and the log says **Killed** | Out of memory. Add swap (step 6.1), choose a larger instance, or analyse a smaller area. |
| **403** "This public demo only shows saved runs" | Read-only mode is working as intended. See step 11. |
| **429 Too Many Requests** | The nginx rate limit. The limits are at the top of the nginx site file; raise them if real users hit them. |

## 14. Stopping it so you don't pay

- **Stop** the instance (EC2 → Instance state → Stop) when you don't need it. Compute and the public IP charges stop, but the 30 GB disk is still billed. When you **Start** it again, it gets a new IP. The `@reboot` DuckDNS job repoints your name within about a minute, and the service and nginx start on their own.
- **Terminate** the instance when you are completely done. This deletes the server and its disk; your code stays on GitHub and your data on your PC.
- Set a **billing alert** (Billing → Budgets) so a forgotten instance can't surprise you.

## Security checklist

- [ ] SSH (port 22) is open only to **My IP**.
- [ ] `.env` and `~/duckdns/duckdns.env` are `chmod 600`, and neither is committed.
- [ ] `READ_ONLY=1` in the service file, unless you mean to let visitors start runs.
- [ ] The OpenRouter key has a credit limit.
- [ ] Ubuntu installs security updates automatically (unattended-upgrades is on by default). Reboot now and then with `sudo reboot`.
