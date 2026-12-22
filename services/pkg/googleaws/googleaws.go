// Package googleaws lets a Google Cloud workload use an AWS role without
// stored AWS keys. AWS trusts the identity token Google gives the workload's
// service account.
package googleaws

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials/stscreds"
	"github.com/aws/aws-sdk-go-v2/service/sts"
)

const metadataURL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity"

// Config returns an AWS config that acts as roleARN.
func Config(region, roleARN, audience string) aws.Config {
	config := aws.Config{Region: region}
	config.Credentials = aws.NewCredentialsCache(stscreds.NewWebIdentityRoleProvider(
		sts.New(sts.Options{Region: region, Credentials: aws.AnonymousCredentials{}}),
		roleARN,
		identityToken{audience: audience},
		func(options *stscreds.WebIdentityRoleOptions) { options.RoleSessionName = "spaceread" },
	))
	return config
}

type identityToken struct{ audience string }

func (t identityToken) GetIdentityToken() ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, metadataURL+"?audience="+url.QueryEscape(t.audience), nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Metadata-Flavor", "Google")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, fmt.Errorf("get google identity token: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("get google identity token: status %d", response.StatusCode)
	}
	return io.ReadAll(io.LimitReader(response.Body, 64<<10))
}
