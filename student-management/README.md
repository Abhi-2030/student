# Student Management: manual deploy on AWS EKS

Needs AWS CLI, Docker, kubectl, eksctl. Run from this folder in one Bash terminal.

## 1. Variables
    aws configure
    export REGION=ap-south-1
    export ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
    export ECR=$ACCOUNT.dkr.ecr.$REGION.amazonaws.com

## 2. Build and push images
    aws ecr create-repository --repository-name student-backend --region $REGION
    aws ecr create-repository --repository-name student-frontend --region $REGION
    aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin $ECR
    docker build --platform linux/amd64 -t $ECR/student-backend:v1 backend
    docker build --platform linux/amd64 -t $ECR/student-frontend:v1 frontend
    docker push $ECR/student-backend:v1
    docker push $ECR/student-frontend:v1

## 3. Create the cluster (includes the tainted database node)
    eksctl create cluster -f cluster.yaml
If student-cluster already exists, add only the database node:
    eksctl create nodegroup -f cluster.yaml --include=db
For another region, edit region and availabilityZones in cluster.yaml.

## 4. Enable EBS storage for MySQL
    eksctl create addon --cluster student-cluster --region $REGION --name eks-pod-identity-agent
    eksctl create podidentityassociation --cluster student-cluster --region $REGION \
      --namespace kube-system --service-account-name ebs-csi-controller-sa \
      --role-name student-ebs-csi-role \
      --permission-policy-arns arn:aws:iam::aws:policy/service-role/AmazonEBSCSIDriverPolicy
    eksctl create addon --cluster student-cluster --region $REGION --name aws-ebs-csi-driver

## 5. Install the ALB controller (needs Helm)
Skip "create addon eks-pod-identity-agent" errors if it is already installed.

    curl -o iam_policy.json https://raw.githubusercontent.com/kubernetes-sigs/aws-load-balancer-controller/v3.6.3/docs/install/iam_policy.json
    aws iam create-policy --policy-name AWSLoadBalancerControllerIAMPolicy --policy-document file://iam_policy.json
    eksctl create podidentityassociation --cluster student-cluster --region $REGION \
      --namespace kube-system --service-account-name aws-load-balancer-controller \
      --role-name student-alb-role \
      --permission-policy-arns arn:aws:iam::$ACCOUNT:policy/AWSLoadBalancerControllerIAMPolicy
    export VPC=$(aws eks describe-cluster --name student-cluster --region $REGION --query cluster.resourcesVpcConfig.vpcId --output text)
    helm repo add eks https://aws.github.io/eks-charts
    helm repo update
    helm install aws-load-balancer-controller eks/aws-load-balancer-controller -n kube-system \
      --version 3.6.3 --set clusterName=student-cluster --set region=$REGION --set vpcId=$VPC \
      --set serviceAccount.name=aws-load-balancer-controller
    kubectl rollout status -n kube-system deploy/aws-load-balancer-controller

## 6. Deploy the app
    sed -i "s|BACKEND_IMAGE|$ECR/student-backend:v1|" k8s/backend.yaml
    sed -i "s|FRONTEND_IMAGE|$ECR/student-frontend:v1|" k8s/frontend.yaml
    kubectl apply -f k8s/namespace.yaml
    kubectl apply -f k8s/
    kubectl get pods -n student -o wide
    kubectl get ingress -n student     # open the ADDRESS after a few minutes

## 7. Prometheus and Grafana
    helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
    helm repo update
    helm install monitoring prometheus-community/kube-prometheus-stack -n monitoring -f monitoring/values.yaml
    kubectl port-forward -n monitoring svc/monitoring-grafana 3000:80
Open http://localhost:3000 (user admin, password ChangeMe123).
Open Dashboards, then "Kubernetes / Compute Resources / Namespace (Pods)", namespace student.
Prometheus (run in another terminal):
    kubectl port-forward -n monitoring svc/monitoring-kube-prometheus-prometheus 9090:9090

## If something fails
    kubectl describe pod POD_NAME -n student
    kubectl logs -n student deploy/backend
    kubectl describe ingress -n student
    kubectl logs -n kube-system deploy/aws-load-balancer-controller

## Delete everything (stops charges)
Delete the Ingress first so the ALB is removed.
    kubectl delete -f k8s/ingress.yaml
    helm uninstall monitoring -n monitoring
    kubectl delete -f k8s/
    eksctl delete cluster -f cluster.yaml
    aws ecr delete-repository --repository-name student-backend --force --region $REGION
    aws ecr delete-repository --repository-name student-frontend --force --region $REGION

Practice project: change the passwords. The app has no login.
