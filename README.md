# Gruscionary

Gruscionary is a Czech shared word and quote collection. Anyone can view and add entries; there is no login, and entries cannot be edited or deleted through the app. The Python server stores the shared collection in SQLite.

## Run with Docker

```sh
docker build -t gruscionary .
docker run --detach --name gruscionary \
  --publish 8080:8080 \
  --volume gruscionary-data:/data \
  gruscionary
```

Open <http://localhost:8080>. The named volume preserves words and quotes when the container restarts.

## Deploy with Rancher

1. Build the image and push it to a container registry accessible to your cluster:

   ```sh
   docker build -t YOUR_REGISTRY/gruscionary:1 .
   docker push YOUR_REGISTRY/gruscionary:1
   ```

   For a private registry, create a registry credential in Rancher and attach it as an image pull secret.

2. In the Rancher cluster and namespace where the app will run, create a PersistentVolumeClaim named `gruscionary-data`. Use at least `1Gi`, access mode `ReadWriteOnce`, and a storage class supported by your cluster.

3. Create a Deployment named `gruscionary` with **one replica** and image `YOUR_REGISTRY/gruscionary:1`. Expose container port `8080/TCP`. Mount the `gruscionary-data` PVC at `/data`. If Rancher exposes the pod `fsGroup` setting, set it to `10001` so the app can write to the volume.

4. Create a `ClusterIP` Service selecting the Deployment's pods. Map Service port `80` to container port `8080`.

5. Create an Ingress in Rancher for your public hostname, route it to the `gruscionary` Service on port `80`, and configure TLS. Point the hostname's DNS record at the public address of your ingress controller.

Open your HTTPS hostname. Visitors can read and add words and quotes without signing in. The shared collection is append-only in the app: entries cannot be deleted. Since adding entries is public, expect that spam is possible; use an ingress rate limit or CAPTCHA if the site is exposed to the internet.

Keep the Deployment at one replica. This app uses SQLite on a mounted volume and is not configured for multiple replicas sharing the database.

## GitHub Pages

GitHub Pages can serve the static frontend, but it cannot run this app's Python API or SQLite database. The site needs a running Gruscionary server for public entries to be saved and shared. If hosting the frontend on GitHub Pages, you also need a separately hosted API and must configure cross-origin requests for your Pages URL, or choose a backend service designed for static sites.
